import { parseCsvRecords } from './parseCsv.ts';
import type { CsvFormatOptions } from './csvFormat.ts';

export const LAB_CSV_HEADERS = [
  'Measurement',
  'Unit',
  'Optimal Range',
  'Good Range',
  'Fair Range',
  'actual value',
] as const;

const aliases = [
  ['marker', 'test', 'biomarker', 'analyte'],
  ['units'],
  ['optimal'],
  ['good'],
  ['fair'],
  ['value', 'result', 'reading'],
];
const headerFields = new Map(
  LAB_CSV_HEADERS.flatMap((field, i) =>
    [field.toLowerCase(), ...aliases[i]!].map((label) => [label, i] as const)
  )
);
const headerLimit = 20;
const limits = {
  rows: headerLimit + 400,
  columns: LAB_CSV_HEADERS.length + 50,
};

export type LabCsvSelection = {
  headerLine?: number;
  columns?: number[];
  useSections?: boolean;
};
type RecordRow = ReturnType<typeof parseCsvRecords>['records'][number];

const headerKey = (cell: string) =>
  cell.trim().toLowerCase().replace(/\s+/g, ' ');
function headerMapping(cells: string[]) {
  const recognized = cells.map((cell) => headerFields.get(headerKey(cell)));
  // Positional indexes keep duplicate headings selectable. Never silently
  // choose among two possible sources for the same field.
  return LAB_CSV_HEADERS.map((_, i) => {
    const first = recognized.indexOf(i);
    return first === recognized.lastIndexOf(i) ? first : -1;
  });
}

function findHeader(records: RecordRow[]) {
  return records.slice(0, headerLimit).find(({ cells }) => {
    if (cells.length < LAB_CSV_HEADERS.length) return false;
    const mapping = headerMapping(cells);
    return mapping.slice(1, 5).every((i) => i >= 0);
  });
}

function readRecords(text: string, options: CsvFormatOptions) {
  const initial = parseCsvRecords(text, options, limits);
  if (options.delimiter !== 'auto' || findHeader(initial.records))
    return initial;
  // A long preamble can defeat Papa's delimiter sniffing. Retry only when
  // column labels provide independent evidence of a delimiter.
  for (const delimiter of [',', ';', '\t', '|'] as const) {
    if (delimiter === initial.delimiter || !text.includes(delimiter)) continue;
    const other = parseCsvRecords(text, { ...options, delimiter }, limits);
    if (findHeader(other.records)) return other;
  }
  return initial;
}

function suggestColumns(
  header: RecordRow,
  body: RecordRow[],
  isNumeric: (value: string) => boolean
) {
  const columns = headerMapping(header.cells);
  if (header.cells.length !== 6 || columns.slice(1, 5).includes(-1))
    return columns;
  const remaining = header.cells
    .map((_, i) => i)
    .filter((i) => !columns.includes(i));
  // Only infer the two outer roles when the data distinguishes them.
  // A second result column or repeated label needs a manual choice.
  if (
    remaining.length !== 2 ||
    remaining.some((i) => headerFields.has(headerKey(header.cells[i]!)))
  )
    return columns;
  const samples = body
    .filter(
      (r) => r.cells.length === 6 && remaining.every((i) => r.cells[i]?.trim())
    )
    .slice(0, 20);
  if (!samples.length) return columns;
  const numeric = remaining.filter(
    (i) =>
      samples.filter((r) => isNumeric(r.cells[i]!)).length > samples.length / 2
  );
  const names = remaining.filter((i) =>
    samples.every((r) => !isNumeric(r.cells[i]!) && /\p{L}/u.test(r.cells[i]!))
  );
  if (numeric.length === 1 && names.length === 1) {
    columns[0] = names[0]!;
    columns[5] = numeric[0]!;
  }
  return columns;
}

export function labCsvLayout(
  input: string,
  options: CsvFormatOptions,
  selection: LabCsvSelection,
  isNumeric: (value: string) => boolean
) {
  const { records, overflow, warnings, delimiter } = readRecords(
    input,
    options
  );
  const preview = records.slice(0, headerLimit);
  const detected = findHeader(preview);
  const header =
    selection.headerLine === undefined
      ? (detected ?? preview.find((r) => r.cells.length >= 6) ?? preview[0])
      : preview.find((r) => r.line === selection.headerLine);
  const index = header ? preview.indexOf(header) : -1;
  const body = records.slice(index + 1);
  const headers = header?.cells.map((h) => h.trim()) ?? [];
  const columns =
    selection.columns ??
    (header ? suggestColumns(header, body, isNumeric) : []);
  const valid =
    columns.length === 6 &&
    new Set(columns).size === 6 &&
    columns.every((i) => Number.isInteger(i) && i >= 0 && i < headers.length);
  const inferred = headerMapping(headers).includes(-1);
  const needsConfirmation =
    index > 0 ||
    headers.length !== 6 ||
    inferred ||
    selection.headerLine !== undefined ||
    selection.columns !== undefined;
  const layout = {
    preview,
    headers,
    columns,
    headerLine: header?.line,
    preamble: preview.slice(0, Math.max(0, index)),
    needsConfirmation,
  };
  return { layout, body, overflow, warnings, delimiter, valid };
}
