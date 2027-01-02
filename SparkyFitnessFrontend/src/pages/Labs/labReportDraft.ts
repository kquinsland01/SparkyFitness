import { isDayString, type LabMarkerAliasLookup } from '@workspace/shared';
import {
  LAB_MARKER_PRESETS,
  labCsvMatcher,
  readLabCsvFields,
  canRememberLabName,
  type LabCsvRow,
  type parseLabCsv,
  type LabAlias,
  labAliasKey,
  parseLabRanges,
  sameLabRangeUnit,
  type LabRangeSnapshot,
  labPresetDefaults,
  sameLabUnit,
  type LabMarker,
  type LabMarkerLabels,
  type LabResultResponse,
  type LabSex,
} from '@workspace/shared';
import { generateClientId } from '@/utils/generateClientId';
import type { LabMarkerSearchChoice as Choice } from './LabMarkerSearch';
import { exactLabValue, exactRangeBound, labEditNumber } from './labFormat';

export function rangeLabels(ranges?: LabRangeSnapshot | null) {
  return {
    optimal: ranges?.optimal?.label ?? '',
    good: ranges?.good?.label ?? '',
    fair: ranges?.fair?.label ?? '',
  };
}
export type ReportRow = {
  csv?: LabCsvRow & {
    match: ReturnType<ReturnType<typeof labCsvMatcher>>;
    mapping?: 'remember' | 'forget';
    checked?: boolean;
    changed?: boolean;
  };
  skipped?: boolean;
  bands: ReturnType<typeof rangeLabels>;
  bandsUnit: string;
  key: string;
  saved?: LabResultResponse;
  referenceSource?: LabResultResponse;
  marker: Choice | null;
  changingMarker?: boolean;
  unitEdited?: boolean;
  text: boolean;
  value: string;
  unit: string;
  boundsUnit?: string;
  low: string;
  high: string;
  fasting?: boolean | null;
  notes: string;
};

function choiceFor(marker: LabMarker): Choice {
  if (marker.markerKey)
    return { kind: 'builtin', key: marker.markerKey, name: marker.name };
  if (marker.markerId)
    return { kind: 'custom', id: marker.markerId, name: marker.name };
  return { kind: 'new', name: marker.name };
}

// Pin a name that the refreshed catalog can now resolve to the same ID
// used for duplicate confirmation. A later rename cannot redirect this save.
export function reviewedMarker(marker: Choice, markers: LabMarker[]): Choice {
  if (marker.kind === 'builtin') return marker;
  const existing = markers.find((m) =>
    marker.kind === 'custom'
      ? m.markerId === marker.id
      : m.markerId && m.name.toLowerCase() === marker.name.trim().toLowerCase()
  );
  return existing ? choiceFor(existing) : marker;
}

export function markerIdentity(choice: Choice, markers: LabMarker[] = []) {
  const marker = reviewedMarker(choice, markers);
  return marker.kind === 'builtin'
    ? 'builtin:' + marker.key
    : marker.kind === 'custom'
      ? 'custom:' + marker.id
      : 'new:' + marker.name.trim().toLowerCase();
}

export function defaultUnit(
  pick: Choice,
  markers: LabMarker[],
  sex: LabSex | null
) {
  const existing = markers.find((m) => m.id === markerIdentity(pick));
  if (existing) return existing.latest?.unit ?? existing.unit;
  const preset =
    pick.kind === 'builtin'
      ? LAB_MARKER_PRESETS.find((p) => p.key === pick.key)
      : null;
  return preset ? labPresetDefaults(preset, sex).unit : '';
}

const rendered = (n?: number | null) => (n == null ? '' : labEditNumber(n));

export function previousReference(row: ReportRow, markers: LabMarker[]) {
  const { marker } = row;
  if (
    row.saved ||
    row.text ||
    !marker ||
    row.low ||
    row.high ||
    !row.unit.trim()
  )
    return;
  const latest = markers.find((m) => m.id === markerIdentity(marker))?.latest;
  if (
    latest &&
    (latest.ref_range_low != null || latest.ref_range_high != null) &&
    sameLabUnit(row.unit, latest.unit, latest.marker_key)
  )
    return latest;
}

export function copyReference(referenceSource: LabResultResponse) {
  return {
    referenceSource,
    boundsUnit: referenceSource.unit,
    low: rendered(referenceSource.ref_range_low),
    high: rendered(referenceSource.ref_range_high),
  };
}

export function newRow(marker?: LabMarker | null): ReportRow {
  return {
    bands: rangeLabels(null),
    bandsUnit: '',
    key: generateClientId(),
    marker: marker ? choiceFor(marker) : null,
    unit: marker?.latest?.unit ?? marker?.unit ?? '',
    value: '',
    low: '',
    high: '',
    notes: '',
    text: false,
  };
}

export function savedRow(
  saved: LabResultResponse,
  markers: LabMarker[],
  labels: LabMarkerLabels
): ReportRow {
  const key = saved.marker_key;
  const custom = saved.custom_marker_id;
  const marker: Choice | null = key
    ? { kind: 'builtin', key, name: labels[key] ?? key }
    : custom
      ? {
          kind: 'custom',
          id: custom,
          name: markers.find((m) => m.markerId === custom)?.name ?? custom,
        }
      : null;
  return {
    bands: rangeLabels(saved.ranges),
    bandsUnit: saved.ranges?.unit ?? saved.unit,
    key: saved.id,
    saved,
    fasting: saved.fasting,
    marker,
    unit: saved.unit,
    boundsUnit: saved.unit,
    text: saved.value_numeric === null,
    value:
      saved.value_numeric === null
        ? (saved.value_text ?? '')
        : labEditNumber(saved.value_numeric),
    low: rendered(saved.ref_range_low),
    high: rendered(saved.ref_range_high),
    notes: saved.notes ?? '',
  };
}

// The editor and submitted payload must agree while the unit is being typed.
// An unknown original unit can be filled in without losing the printed bounds.
export function reportBounds(row: ReportRow) {
  const key = row.marker?.kind === 'builtin' ? row.marker.key : null;
  return !row.boundsUnit?.trim() || sameLabUnit(row.unit, row.boundsUnit, key)
    ? { low: row.low, high: row.high }
    : { low: '', high: '' };
}

export function chooseReportMarker(
  row: ReportRow,
  marker: Choice,
  markers: LabMarker[],
  sex: LabSex | null
): Partial<ReportRow> {
  const pick = { marker, changingMarker: false };
  if (
    row.marker &&
    markerIdentity(row.marker, markers) === markerIdentity(marker, markers)
  )
    return pick;
  // Picking a different marker must not relabel a number already entered.
  // Bounds from the previous marker don't describe the new one.
  return {
    bands: rangeLabels(null),
    bandsUnit: '',
    ...pick,
    unit:
      row.unitEdited || row.value.trim()
        ? row.unit
        : defaultUnit(marker, markers, sex),
    referenceSource: undefined,
    boundsUnit: undefined,
    low: '',
    high: '',
  };
}

export function prepareRow(row: ReportRow) {
  const { marker, saved } = row;
  if (!marker || row.changingMarker) return { error: 'marker' } as const;
  const range = reportBounds(row);
  if (row.csv) {
    if (
      !row.csv.checked &&
      row.csv.issues.some((issue) => issue === 'columns' || issue === 'quotes')
    )
      return { error: 'columns' } as const;
    if (!row.unit.trim() || row.unit.trim().length > 40)
      return { error: 'unit' } as const;
  }
  const fields = row.csv
    ? readLabCsvFields(
        {
          value: row.text ? '' : row.value,
          bands: row.bands,
          low: range.low,
          high: range.high,
        },
        row.csv.decimal
      )
    : null;
  if (fields?.ambiguousNumber) return { error: 'decimal' } as const;
  if (fields?.invalidBound) return { error: 'range' } as const;
  const numeric = row.text
    ? null
    : fields
      ? fields.numeric
      : exactLabValue(row.value, saved?.value_numeric);
  if (row.text ? !row.value.trim() : numeric === null)
    return { error: 'value' } as const;
  const reference = saved ?? row.referenceSource;
  const low = exactRangeBound(
    fields?.low ?? range.low,
    reference?.ref_range_low
  );
  const high = exactRangeBound(
    fields?.high ?? range.high,
    reference?.ref_range_high
  );
  if (
    !low.ok ||
    !high.ok ||
    (low.value !== null && high.value !== null && low.value > high.value)
  )
    return { error: 'range' } as const;
  let ranges: LabRangeSnapshot | null;
  try {
    ranges = parseLabRanges(
      row.bandsUnit || row.unit,
      fields?.bands ?? row.bands
    );
  } catch {
    return { error: 'bands' } as const;
  }
  if (
    ranges &&
    (row.text ||
      !sameLabRangeUnit(
        ranges.unit,
        row.unit,
        marker.kind === 'builtin' ? marker.key : null
      ))
  )
    return { error: 'bands' } as const;
  return {
    result: {
      ...(row.csv?.mapping
        ? { mapping: { source_name: row.csv.name, action: row.csv.mapping } }
        : {}),
      ...(ranges || saved?.ranges ? { ranges } : {}),
      ...(saved ? { id: saved.id } : {}),
      ...(marker.kind === 'builtin'
        ? { marker_key: marker.key }
        : marker.kind === 'custom'
          ? { custom_marker_id: marker.id }
          : { custom_marker_name: marker.name }),
      explicit_marker: true,
      fasting: row.fasting ?? null,
      value_numeric: numeric,
      value_text: row.text
        ? row.value.trim()
        : numeric !== null && numeric === saved?.value_numeric
          ? saved.value_text
          : null,
      unit: row.unit.trim(),
      ref_range_low: low.value,
      ref_range_high: high.value,
      notes: row.notes.trim() || null,
    },
  };
}

const months =
  'january february march april may june july august september october november december'.split(
    ' '
  );
export function csvCollectionTime({ layout }: ReturnType<typeof parseLabCsv>) {
  // Only offer a time aligned with this collection. Ignore export labels
  // and preserve wall-clock time even when the file includes a zone.
  const column = layout.columns[5];
  if (column == null || column < 0) return;
  const candidates = layout.preamble.flatMap(({ cells }) => {
    const label = cells[column]?.trim();
    if (!label || cells.length !== layout.headers.length) return [];
    if (
      cells.some((cell) =>
        /\b(?:export(?:ed)?|generated|printed|downloaded|updated|reported)\b/i.test(
          cell
        )
      )
    )
      return [];
    // Parse the calendar and clock independently. Local Date construction
    // silently shifts a collection in a browser's daylight-saving gap.
    const local = label.replace(
      / (?:[A-Z]{3,5}|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/,
      ''
    );
    const iso = /^(\d{4}-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(local);
    if (iso && isDayString(iso[1]!))
      return [{ label, date: iso[1]!, time: iso[2] + ':' + iso[3] }];
    const named =
      /^([a-z]+) (\d{1,2}), (\d{4}), (0?[1-9]|1[012]):([0-5]\d) (am|pm)$/i.exec(
        local
      );
    if (!named) return [];
    const month =
      months.findIndex(
        (m) =>
          named[1]!.toLowerCase() === m ||
          named[1]!.toLowerCase() === m.slice(0, 3)
      ) + 1;
    const date = [
      named[3],
      String(month).padStart(2, '0'),
      named[2]!.padStart(2, '0'),
    ].join('-');
    const hour =
      (Number(named[4]) % 12) + (named[6]!.toLowerCase() === 'pm' ? 12 : 0);
    if (month && isDayString(date))
      return [
        { label, date, time: String(hour).padStart(2, '0') + ':' + named[5] },
      ];
    return [];
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function csvDraft(
  source: LabCsvRow[],
  markers: LabMarker[],
  labels: LabMarkerLabels,
  aliases: LabAlias[],
  merged: readonly LabMarkerAliasLookup[] = []
): ReportRow[] {
  const match = labCsvMatcher(markers, labels, aliases, merged);
  return source.map((r) => {
    const found = canRememberLabName(r)
      ? match(r.name)
      : { kind: 'unknown' as const };
    return {
      ...newRow(),
      marker:
        found.kind === 'exact' || found.kind === 'saved' ? found.target : null,
      bands: r.source.bands,
      bandsUnit: r.unit,
      unit: r.unit,
      value: r.source.value,
      csv: { ...r, match: found },
    };
  });
}

export function conflictingMappings(rows: ReportRow[]) {
  const targets = new Map<string, string>();
  for (const { csv, marker, skipped } of rows) {
    if (!csv?.mapping || !marker || skipped) continue;
    const name = labAliasKey(csv.name);
    const id = csv.mapping === 'forget' ? 'forget' : markerIdentity(marker);
    if (targets.has(name) && targets.get(name) !== id) return true;
    targets.set(name, id);
  }
  return false;
}
export function chooseCsvMarker(row: ReportRow, marker: Choice) {
  return {
    marker,
    changingMarker: false,
    csv: row.csv
      ? { ...row.csv, changed: true, mapping: undefined }
      : undefined,
  };
}
