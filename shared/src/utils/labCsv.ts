import { LAB_MARKER_PRESETS } from '../constants/labMarkers.ts';
import {
  labAliasKey,
  type LabAlias,
} from '../schemas/api/LabResults.api.zod.ts';
import { detectDecimalFormat } from './csvFormat.ts';
import { labCsvLayout, type LabCsvSelection } from './labCsvLayout.ts';
export { LAB_CSV_HEADERS, type LabCsvSelection } from './labCsvLayout.ts';
import { toNumber, type DecimalFormat } from './csvValue.ts';
import type { CsvFormatOptions } from './csvFormat.ts';
import { parseLabRanges, parseLabInterval } from './labRanges.ts';
import {
  labPresetName,
  resolveLabMarkerAlias,
  type LabMarkerAliasLookup,
  type LabMarker,
  type LabMarkerLabels,
} from './labResults.ts';

type Bands = Record<'optimal' | 'good' | 'fair', string>;
export type LabCsvRow = {
  number: number;
  section?: string;
  name: string;
  unit: string;
  bands: Bands;
  source: { value: string; bands: Bands };
  decimal: CsvFormatOptions['decimal'];
  value: string;
  cells: string[];
  issues: ('columns' | 'quotes' | 'number' | 'ranges' | 'name' | 'unit')[];
};

// A leading zero or an omitted whole part cannot be a thousands group.
// The same token must mean the same thing in a limit and an actual value.
const ambiguous = /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/;
function decimalLiteral(raw: string, format: DecimalFormat) {
  const grouped =
    ambiguous.test(raw) && raw.includes(format === 'eu' ? '.' : ',');
  return grouped ? raw.replace(/[.,]/, '') : raw.replace(',', '.');
}

export function labCsvNumber(text: string, format: DecimalFormat) {
  const raw = text.trim().replace('−', '-');
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(raw)) return null;
  const normalized = decimalLiteral(raw, format);
  const n = toNumber(normalized, 'us');
  if (n === undefined) return null;
  try {
    return parseLabInterval('≤' + normalized)?.high === n ? n : null;
  } catch {
    return null;
  }
}

export function canRememberLabName(row: LabCsvRow) {
  return (
    !!row.name &&
    row.name.length <= 200 &&
    !/[\r\n]/.test(row.name) &&
    !row.issues.some((i) => i === 'columns' || i === 'quotes')
  );
}

// Always edit source literals. Reinterpreting a normalized decimal as a
// grouped number (or vice versa) can change a result by a factor of 1000.
export function readLabCsvFields(
  fields: { value: string; bands: Bands; low?: string; high?: string },
  decimal: CsvFormatOptions['decimal']
) {
  // US and EU only differ for ambiguous tokens, blocked in automatic mode.
  const format = decimal === 'auto' ? 'us' : decimal;
  let ambiguousNumber = false;
  function normalized(token: string) {
    if (decimal === 'auto' && ambiguous.test(token)) ambiguousNumber = true;
    return decimalLiteral(token, format);
  }
  const literal = (s: string) => normalized(s.trim().replace('−', '-'));
  const interval = (s: string) =>
    s.replace(/[\d.,]+/g, (token) =>
      /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(token) ? normalized(token) : token
    );
  const numeric = labCsvNumber(fields.value, format);
  const { optimal, good, fair } = fields.bands;
  return {
    numeric,
    value: numeric === null ? fields.value : literal(fields.value),
    bands: {
      optimal: interval(optimal),
      good: interval(good),
      fair: interval(fair),
    },
    invalidBound: [fields.low, fields.high].some(
      (raw) => !!raw?.trim() && labCsvNumber(raw, format) === null
    ),
    low: literal(fields.low ?? ''),
    high: literal(fields.high ?? ''),
    ambiguousNumber,
  };
}

export function parseLabCsv(
  input: string,
  options: CsvFormatOptions,
  selection: LabCsvSelection = {}
) {
  const { layout, body, overflow, warnings, delimiter, valid } = labCsvLayout(
    input,
    options,
    selection,
    (value) => labCsvNumber(value, 'us') !== null
  );
  const { columns, headers } = layout;
  const sections: { name: string; line: number }[] = [];
  const detection = {
    delimiter,
    delimiterFailed: warnings.some((w) => w.code === 'UndetectableDelimiter'),
    decimal: detectDecimalFormat(
      body.map(({ cells }) => ({ result: cells[columns[5]!] ?? '' })),
      ['result']
    ),
  };
  const preview = {
    layout,
    detection,
    sections,
    warnings,
    rows: undefined,
    error: undefined,
    needsDecimalChoice: false,
  };
  if (overflow) return { ...preview, error: overflow } as const;
  if (!valid) return { ...preview, error: 'headers' } as const;
  const quoteError = warnings.some(
    (w) => w.code === 'InvalidQuotes' || w.code === 'MissingQuotes'
  );
  let needsDecimalChoice = false;
  let section: string | undefined;
  const rows: LabCsvRow[] = [];
  for (const { cells, line: number } of body) {
    const issues: LabCsvRow['issues'] = [];
    if (cells.length !== headers.length) issues.push('columns');
    if (quoteError) issues.push('quotes');
    const [name = '', unit = '', optimal = '', good = '', fair = '', raw = ''] =
      columns.map((c) => cells[c]?.trim() ?? '');
    if (
      !quoteError &&
      name &&
      (cells.length === headers.length || cells.length === 1) &&
      cells.every((cell, i) => i === columns[0] || !cell.trim())
    ) {
      sections.push({ name, line: number });
      if (selection.useSections !== false) {
        section = name;
        continue;
      }
    }
    if (rows.length >= 200) return { ...preview, error: 'limit' } as const;
    if (!name) issues.push('name');
    if (!unit || unit.length > 40) issues.push('unit');
    const source = { value: raw, bands: { optimal, good, fair } };
    const { numeric, value, bands, ambiguousNumber } = readLabCsvFields(
      source,
      options.decimal
    );
    if (numeric === null) issues.push('number');
    if (ambiguousNumber) needsDecimalChoice = true;
    // A range snapshot needs a valid unit. Report the unit first, then
    // validate the intervals against the corrected unit in the editor.
    if (!issues.includes('unit')) {
      try {
        parseLabRanges(unit, bands);
      } catch {
        issues.push('ranges');
      }
    }
    rows.push({
      section,
      name,
      unit,
      bands,
      number,
      cells,
      issues,
      value,
      source,
      decimal: options.decimal,
    });
  }
  if (!rows.length) return { ...preview, error: 'empty' } as const;
  return { ...preview, rows, needsDecimalChoice } as const;
}

type Target =
  | { kind: 'builtin'; key: string; name: string }
  | { kind: 'custom'; id: string; name: string };
const similar = (s: string) => labAliasKey(s).replace(/\s*([()])\s*/g, '$1');

export function labCsvMatcher(
  markers: LabMarker[],
  labels: LabMarkerLabels,
  aliases: LabAlias[],
  merged: readonly LabMarkerAliasLookup[] = []
) {
  const choices: { target: Target; names: string[] }[] = LAB_MARKER_PRESETS.map(
    (p) => {
      const name = labPresetName(p, labels);
      return {
        target: { kind: 'builtin', key: p.key, name },
        names: [name, p.displayName, ...p.aliases],
      };
    }
  );
  for (const marker of markers)
    if (marker.markerId)
      choices.push({
        target: { kind: 'custom', id: marker.markerId, name: marker.name },
        names: [marker.name],
      });
  return (name: string) => {
    const key = labAliasKey(name);
    const saved = aliases.find((a) => a.normalized_name === key);
    if (saved) {
      const match = choices.find(({ target }) =>
        target.kind === 'builtin'
          ? target.key === saved.marker_key
          : target.id === saved.custom_marker_id
      );
      return match
        ? ({ kind: 'saved', target: match.target } as const)
        : ({ kind: 'stale' } as const);
    }
    const candidates = choices.filter((c) =>
      c.names.some((n) => similar(n) === similar(name))
    );
    const only = candidates.length === 1 ? candidates[0]?.target : null;
    const exactName = resolveLabMarkerAlias(merged, name, null);
    const redirected =
      exactName ??
      resolveLabMarkerAlias(
        merged,
        null,
        only?.kind === 'builtin' ? only.key : null
      );
    if (redirected) {
      const hit = choices.find(({ target }) =>
        target.kind === 'builtin'
          ? target.key === redirected.marker_key
          : target.id === redirected.custom_marker_id
      );
      return hit
        ? ({
            kind:
              exactName ||
              candidates[0]?.names.some((n) => labAliasKey(n) === key)
                ? 'exact'
                : 'suggestion',
            target: hit.target,
          } as const)
        : ({ kind: 'unknown' } as const);
    }
    const first = candidates[0];
    if (!first) return { kind: 'unknown' } as const;
    if (candidates.length !== 1)
      return {
        kind: 'ambiguous',
        candidates: candidates.map((c) => c.target),
      } as const;
    return {
      kind: first.names.some((n) => labAliasKey(n) === key)
        ? 'exact'
        : 'suggestion',
      target: first.target,
    } as const;
  };
}
