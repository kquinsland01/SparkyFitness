import {
  DEFERRED_BODY_PREFIX,
  beginBodyExport,
  deferBodyReading,
} from '../shared/bodyWritebackRecovery';
import { trackedInsert } from './trackedInsert';
import { hasLegacyExports, recordIds } from '../shared/writebackTracking';
import type { WritebackAccount } from '../shared/writebackAccount';
import { readForDuplicateCheck } from './duplicateCheck';
import {
  deleteRecordsByUuids,
  readRecords,
  RecordingMethod,
  type HealthConnectRecord,
} from 'react-native-health-connect';
import { addLog } from '../LogService';
import {
  HEALTH_PREFERENCE_PREFIX,
  loadHealthPreference,
  saveHealthPreference,
} from './preferences';
import { bodyReadingTime, isOwnWrittenBodyRecord } from './dataTransformation';
import {
  BODY_CLIENT_RECORD_PREFIX,
  bodyMeasuredAt,
  bodyRecordTime,
  bodySignatureKey,
  bodySlotEmpty,
  bodyValueForDay,
  bodyWriteSignature,
  matchesOtherAppValue,
  type BodyWritebackMetricId,
} from '../shared/bodyWriteback';
import type { CheckInMeasurementRange } from '../../types/measurements';

// Body measurement write-back (#2465) to Health Connect: one instantaneous record
// per metric per day at its measured time or local noon, replaced on edits
// (delete the ids written last time, insert a fresh id, as nutrition does).
// Units are the store's own: Mass in kilograms, Height in meters (Health Connect
// has no centimeters), BodyFat as a 0 to 100 percentage.

type HealthConnectBodyMetricId = Exclude<
  BodyWritebackMetricId,
  'waistCircumference'
>;

export type HealthConnectBodyRecordType =
  'Weight' | 'BodyFat' | 'Height' | 'BoneMass' | 'BodyWaterMass';

const RECORD_TYPE: Record<
  HealthConnectBodyMetricId,
  HealthConnectBodyRecordType
> = {
  weight: 'Weight',
  bodyFat: 'BodyFat',
  height: 'Height',
  boneMass: 'BoneMass',
  bodyWaterMass: 'BodyWaterMass',
};

/** Every record type body write-back writes, for removing them. */
export const HEALTH_CONNECT_BODY_RECORD_TYPES: HealthConnectBodyRecordType[] =
  Object.values(RECORD_TYPE);

export const isHealthConnectBodyMetric = (
  id: string
): id is HealthConnectBodyMetricId => id in RECORD_TYPE;

const CM_PER_M = 100;

/** Fresh per-run id (see writebackMappers for why ids are never reused). */
export const bodyClientRecordId = (
  metric: HealthConnectBodyMetricId,
  date: string,
  version: number
): string => `${BODY_CLIENT_RECORD_PREFIX}${metric}-${date}-${version}`;

/** One day's value as a Health Connect record, in the record's own units. */
export const bodyValueToRecord = (
  metric: HealthConnectBodyMetricId,
  date: string,
  value: number,
  time: Date,
  version: number
): HealthConnectRecord => {
  const base = {
    time: time.toISOString(),
    metadata: {
      clientRecordId: bodyClientRecordId(metric, date, version),
      clientRecordVersion: version,
      recordingMethod: RecordingMethod.RECORDING_METHOD_MANUAL_ENTRY,
    },
  };
  switch (metric) {
    case 'weight':
      return {
        ...base,
        recordType: 'Weight',
        weight: { value, unit: 'kilograms' },
      } as HealthConnectRecord;
    case 'bodyFat':
      return {
        ...base,
        recordType: 'BodyFat',
        percentage: value,
      } as HealthConnectRecord;
    case 'height':
      return {
        ...base,
        recordType: 'Height',
        height: { value: value / CM_PER_M, unit: 'meters' },
      } as HealthConnectRecord;
    case 'boneMass':
      return {
        ...base,
        recordType: 'BoneMass',
        mass: { value, unit: 'kilograms' },
      } as HealthConnectRecord;
    case 'bodyWaterMass':
      return {
        ...base,
        recordType: 'BodyWaterMass',
        mass: { value, unit: 'kilograms' },
      } as HealthConnectRecord;
  }
};

const nested = (rec: Record<string, unknown>, field: string, key: string) => {
  const inner = rec[field] as Record<string, unknown> | undefined;
  const value = inner?.[key];
  return typeof value === 'number' ? value : null;
};

/** A read record's value in the units bodyValueForDay uses (kg, cm, percent). */
export const bodyValueFromRecord = (
  metric: HealthConnectBodyMetricId,
  rec: Record<string, unknown>
): number | null => {
  switch (metric) {
    case 'weight':
      return nested(rec, 'weight', 'inKilograms');
    case 'bodyFat':
      return typeof rec.percentage === 'number'
        ? rec.percentage
        : nested(rec, 'percentage', 'inPercent');
    case 'height': {
      const meters = nested(rec, 'height', 'inMeters');
      return meters === null ? null : meters * CM_PER_M;
    }
    case 'boneMass':
    case 'bodyWaterMass':
      return nested(rec, 'mass', 'inKilograms');
  }
};

// Include all java.time.ZoneOffset values (±18h), then filter by the
// recorded day. Visibility must cover the entire padded query.
const DAY_MS = 86_400_000;
const OFFSET_MARGIN = 18 * 3_600_000;

// A reinstall can leave Sparky records in Health Connect without the local
// deletion handles. The client ID identifies a metric and day, never a profile.
// Use an exact weight match to avoid another copy, never to recover ownership.
const matchingWeightId = (
  rec: Record<string, unknown>,
  date: string,
  weight: number,
  measuredAt?: Date
): string | null => {
  const id = (rec.metadata as { clientRecordId?: unknown })?.clientRecordId;
  const prefix = `${BODY_CLIENT_RECORD_PREFIX}weight-${date}-`;
  return typeof id === 'string' &&
    id.startsWith(prefix) &&
    /^\d+$/.test(id.slice(prefix.length)) &&
    (!measuredAt ||
      Date.parse(bodyReadingTime(rec)?.timestamp ?? '') ===
        measuredAt.getTime()) &&
    bodyValueFromRecord('weight', rec)?.toFixed(4) === weight.toFixed(4)
    ? id
    : null;
};

const duplicateCandidates = async (
  metric: HealthConnectBodyMetricId,
  date: string,
  start: number,
  target: number,
  measuredAt?: Date
) => {
  const weightIds: string[] = [];
  const startTime = new Date(start).toISOString();
  const endTime = new Date(start + DAY_MS + 2 * OFFSET_MARGIN).toISOString();
  const values: number[] = [];
  let pageToken: string | undefined;
  do {
    const page = await readRecords(RECORD_TYPE[metric], {
      timeRangeFilter: {
        operator: 'between',
        startTime,
        endTime,
      },
      pageToken,
    });
    for (const rec of page.records as unknown as Record<string, unknown>[]) {
      if (isOwnWrittenBodyRecord(rec)) {
        if (metric === 'weight') {
          const id = matchingWeightId(rec, date, target, measuredAt);
          if (id) weightIds.push(id);
        }
        continue;
      }
      const reading = bodyReadingTime(rec);
      if (
        !reading ||
        (reading.date !== date &&
          Date.parse(reading.timestamp) !== measuredAt?.getTime())
      )
        continue;
      const value = bodyValueFromRecord(metric, rec);
      if (value !== null) values.push(value);
    }
    pageToken = page.pageToken || undefined;
  } while (pageToken);
  return { otherApp: matchesOtherAppValue(metric, target, values), weightIds };
};

const capitalized = (metric: string) =>
  metric.charAt(0).toUpperCase() + metric.slice(1);
const idsKey = (metric: HealthConnectBodyMetricId, date: string) =>
  `writebackBody${capitalized(metric)}Ids:${date}`;
/**
 * The start of the per-day id-list keys for the metric written as this record
 * type, or null for a type body write-back never writes. Removal keeps these
 * lists when deleting that type failed, so the next write still deletes the
 * records that survived.
 */
export const bodyIdsKeyPrefixFor = (recordType: string): string | null => {
  const metric = (Object.keys(RECORD_TYPE) as HealthConnectBodyMetricId[]).find(
    (m) => RECORD_TYPE[m] === recordType
  );
  return metric ? `writebackBody${capitalized(metric)}Ids:` : null;
};

/**
 * Write one body metric for one day. Skips an unchanged day, defers future times,
 * writes nothing when another app already recorded the same value (only
 * checked with read access, `canReadOthers`), and removes what it wrote before
 * when the value changed or was cleared. Errors propagate so the caller can stop
 * on a quota error.
 */
export const writeBodyMetricForDate = async (
  account: WritebackAccount,
  metric: HealthConnectBodyMetricId,
  date: string,
  row: CheckInMeasurementRange | undefined,
  version: number,
  canReadOthers: boolean,
  now: Date = new Date(),
  preferenceKey?: string,
  isRecovery = false
): Promise<void> => {
  if (await hasLegacyExports(HEALTH_PREFERENCE_PREFIX, idsKey(metric, date)))
    return;
  const label = `[Writeback] Body ${metric} ${date}`;
  const value = bodyValueForDay(metric, row);
  // A partial or invalid response must neither delete a previously exported
  // measurement nor establish a baseline for a future first arrival.
  if (value === null && !bodySlotEmpty(metric, row)) return;
  const key = account.key(bodySignatureKey(metric, date));
  const measuredAt = bodyMeasuredAt(metric, row);
  const time = value === null ? null : bodyRecordTime(date, now, measuredAt);
  if (value !== null && time === null) {
    if (measuredAt)
      await deferBodyReading(
        account,
        { loadHealthPreference, saveHealthPreference },
        preferenceKey,
        key
      );
    addLog(`${label}: deferred until the record time`, 'DEBUG');
    return;
  }

  const signature = bodyWriteSignature(value, time);
  const stored = await loadHealthPreference<string>(key);
  const completed = stored?.startsWith(DEFERRED_BODY_PREFIX)
    ? stored.slice(DEFERRED_BODY_PREFIX.length)
    : stored;
  const deferred = completed !== stored;
  if (signature === completed) {
    if (deferred) await saveHealthPreference(key, signature);
    addLog(`${label}: unchanged — skipped`, 'DEBUG');
    return;
  }
  const firstReading = value !== null && (stored === null || stored === 'none');
  const reserveExport = () =>
    beginBodyExport(
      account,
      { loadHealthPreference, saveHealthPreference },
      preferenceKey,
      key,
      firstReading
    );
  let candidates: { otherApp: boolean; weightIds: string[] } | undefined;
  if (value !== null && time !== null && canReadOthers) {
    // Only an edit to a completed export needs a deferred marker. A first
    // attempt has no previous export, and an interrupted write must stay
    // interrupted even if its duplicate check fails again.
    if (stored && stored !== 'none' && !deferred)
      await saveHealthPreference(key, DEFERRED_BODY_PREFIX + stored);
    // The bridge exposes no first-grant timestamp. Only the last 30 days
    // are guaranteed readable without history access after a re-grant.
    const start = Date.parse(`${date}T00:00:00Z`) - OFFSET_MARGIN;
    const requiresHistory = isRecovery && start < now.getTime() - 30 * DAY_MS;
    candidates = await readForDuplicateCheck(
      RECORD_TYPE[metric],
      () => duplicateCandidates(metric, date, start, value, measuredAt),
      requiresHistory
    ).catch(async (error: unknown) => {
      // A first reading may leave the rolling window tomorrow. The planner
      // cannot reserve an untracked day or one it missed during an index
      // outage. Recheck consent before leaving a retry for either case.
      if (firstReading && preferenceKey && account.current()) {
        try {
          await reserveExport();
        } catch {
          // Preserve the native error so quota exhaustion still stops sync.
          addLog(`${label}: could not confirm retry reservation`, 'ERROR');
        }
      }
      throw error;
    });
  }

  if (!(await reserveExport())) return;

  const previous = recordIds(
    (await loadHealthPreference<string[]>(account.key(idsKey(metric, date)))) ??
      []
  );
  const records: HealthConnectRecord[] = [];
  if (value !== null && time !== null) {
    if (
      candidates?.otherApp ||
      candidates?.weightIds.some((id) => !previous.includes(id))
    ) {
      addLog(`${label}: matching record already exists — skipped`, 'INFO');
    } else {
      records.push(bodyValueToRecord(metric, date, value, time, version));
    }
  }
  if (previous.length > 0) {
    account.check();
    await deleteRecordsByUuids(RECORD_TYPE[metric], [], previous);
    await saveHealthPreference(account.key(idsKey(metric, date)), []);
  }
  await trackedInsert(account, idsKey(metric, date), records);
  await saveHealthPreference(key, signature);
  addLog(`${label}: wrote ${records.length} record(s)`, 'INFO');
};
