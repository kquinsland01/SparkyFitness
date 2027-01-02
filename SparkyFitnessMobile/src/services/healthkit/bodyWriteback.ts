import {
  DEFERRED_BODY_PREFIX,
  beginBodyExport,
  deferBodyReading,
} from '../shared/bodyWritebackRecovery';
import { replaceSamples } from './trackedSamples';
import { hasLegacyExports } from '../shared/writebackTracking';
import type { WritebackAccount } from '../shared/writebackAccount';
import {
  saveQuantitySample,
  queryQuantitySamples,
} from '@kingstinct/react-native-healthkit';
import { addLog } from '../LogService';
import {
  HEALTH_PREFERENCE_PREFIX,
  loadHealthPreference,
  saveHealthPreference,
} from './preferences';
import {
  BODY_WRITEBACK_METADATA_KEY,
  bodyMeasuredAt,
  bodyRecordTime,
  bodySignatureKey,
  bodySlotEmpty,
  bodyValueForDay,
  bodyWriteSignature,
  localDayBounds,
  matchesOtherAppValue,
  type BodyWritebackMetricId,
} from '../shared/bodyWriteback';
import type { CheckInMeasurementRange } from '../../types/measurements';
import { isOwnWrittenBodySample } from './dataTransformation';

// Body measurement write-back (#2465) to Apple Health: one quantity sample per
// metric per day at its measured time or local noon, replaced on edits
// (delete the UUIDs saved last time, then save, as water does). Each sample
// carries BODY_WRITEBACK_METADATA_KEY so the read side skips it. Units: kg and
// cm as stored; body fat is a 0 to 1 fraction in HealthKit's '%' unit.

type HealthKitBodyMetricId = Extract<
  BodyWritebackMetricId,
  'weight' | 'bodyFat' | 'height' | 'waistCircumference'
>;

const IDENTIFIER = {
  weight: 'HKQuantityTypeIdentifierBodyMass',
  bodyFat: 'HKQuantityTypeIdentifierBodyFatPercentage',
  height: 'HKQuantityTypeIdentifierHeight',
  waistCircumference: 'HKQuantityTypeIdentifierWaistCircumference',
} as const;

type BodyIdentifier = (typeof IDENTIFIER)[HealthKitBodyMetricId];

/** Every sample type body write-back saves, for the write gate and removal. */
export const HEALTHKIT_BODY_IDENTIFIERS: BodyIdentifier[] =
  Object.values(IDENTIFIER);

export const isHealthKitBodyMetric = (
  id: string
): id is HealthKitBodyMetricId => id in IDENTIFIER;

export const bodyIdentifierFor = (
  metric: HealthKitBodyMetricId
): BodyIdentifier => IDENTIFIER[metric];

const PERCENT_PER_FRACTION = 100;

/**
 * The unit and quantity HealthKit is given for a day's value (kg, cm, percent).
 * The '%' unit is a fraction, so 25 % body fat is saved as 0.25.
 */
export const bodyQuantityFor = (
  metric: HealthKitBodyMetricId,
  value: number
): { unit: 'kg' | '%' | 'cm'; quantity: number } => {
  switch (metric) {
    case 'weight':
      return { unit: 'kg', quantity: value };
    case 'bodyFat':
      return { unit: '%', quantity: value / PERCENT_PER_FRACTION };
    case 'height':
    case 'waistCircumference':
      return { unit: 'cm', quantity: value };
  }
};

/** Values other apps saved on the day, in the units bodyValueForDay uses. */
const otherAppValues = async (
  metric: HealthKitBodyMetricId,
  date: string,
  time: Date
): Promise<number[]> => {
  const { start, end } = localDayBounds(date);
  const { unit } = bodyQuantityFor(metric, 0);
  // A change of zone can put the exact measurement outside this local day.
  const outsideDay = time < start || time > end;
  const samples = await queryQuantitySamples(IDENTIFIER[metric], {
    ascending: false,
    limit: 0,
    unit,
    filter: {
      date: {
        startDate: time < start ? new Date(time.getTime() - 1) : start,
        endDate: time > end ? new Date(time.getTime() + 1) : end,
      },
    },
  });
  if (!Array.isArray(samples)) return [];
  return samples
    .filter((s) => {
      if (isOwnWrittenBodySample(s)) return false;
      if (!outsideDay) return true;
      const at = new Date(s.startDate);
      return (at >= start && at <= end) || at.getTime() === time.getTime();
    })
    .map((s) =>
      metric === 'bodyFat' ? s.quantity * PERCENT_PER_FRACTION : s.quantity
    );
};

const capitalized = (metric: string) =>
  metric.charAt(0).toUpperCase() + metric.slice(1);
const uuidsKey = (metric: HealthKitBodyMetricId, date: string) =>
  `writebackBody${capitalized(metric)}Uuids:${date}`;
/**
 * The start of the per-day UUID-list keys for the metric saved as this sample
 * type, or null for a type body write-back never saves. Removal keeps these
 * lists when deleting that type failed, so the next write still deletes the
 * samples that survived.
 */
export const bodyUuidsKeyPrefixFor = (identifier: string): string | null => {
  const metric = (Object.keys(IDENTIFIER) as HealthKitBodyMetricId[]).find(
    (m) => IDENTIFIER[m] === identifier
  );
  return metric ? `writebackBody${capitalized(metric)}Uuids:` : null;
};

/**
 * Write one body metric for one day. Skips an unchanged day, defers future times,
 * saves nothing when another app already has the same value (HealthKit
 * hides whether read access was given, so a denied read just finds nothing and
 * the value is saved), and deletes what it saved before when the value changed or
 * was cleared. A failed delete keeps those UUIDs and the old signature, so the
 * next run tries again rather than leaving a stray sample.
 */
export const writeBodyMetricForDate = async (
  account: WritebackAccount,
  metric: HealthKitBodyMetricId,
  date: string,
  row: CheckInMeasurementRange | undefined,
  version: number,
  now: Date = new Date(),
  preferenceKey?: string
): Promise<void> => {
  if (await hasLegacyExports(HEALTH_PREFERENCE_PREFIX, uuidsKey(metric, date)))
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
  if (signature === stored || stored === DEFERRED_BODY_PREFIX + signature) {
    if (signature !== stored) await saveHealthPreference(key, signature);
    addLog(`${label}: unchanged — skipped`, 'DEBUG');
    return;
  }
  let save = value !== null && time !== null;
  if (save && value !== null && time !== null) {
    try {
      if (
        matchesOtherAppValue(
          metric,
          value,
          await otherAppValues(metric, date, time)
        )
      ) {
        addLog(`${label}: another app has the same value — skipped`, 'INFO');
        save = false;
      }
    } catch (error) {
      // Without the read the day is written, as without read access.
      addLog(
        `${label}: could not read other apps' values: ${error instanceof Error ? error.message : String(error)}`,
        'WARNING'
      );
    }
  }

  const marker = account.key(`${metric}-${date}-${version}`);
  const samples =
    save && value !== null && time !== null
      ? [{ ...bodyQuantityFor(metric, value), time }]
      : [];
  if (
    !(await beginBodyExport(
      account,
      { loadHealthPreference, saveHealthPreference },
      preferenceKey,
      key,
      value !== null && stored === null
    ))
  )
    return;

  await replaceSamples(
    account,
    uuidsKey(metric, date),
    IDENTIFIER[metric],
    marker,
    samples,
    (sample) =>
      saveQuantitySample(
        IDENTIFIER[metric],
        sample.unit,
        sample.quantity,
        sample.time,
        sample.time,
        { [BODY_WRITEBACK_METADATA_KEY]: marker }
      ),
    BODY_WRITEBACK_METADATA_KEY
  );
  await saveHealthPreference(key, signature);
  addLog(`${label}: wrote ${save ? 1 : 0} sample(s)`, 'INFO');
};
