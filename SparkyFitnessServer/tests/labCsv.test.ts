import { expect, it } from 'vitest';
import {
  parseLabCsv,
  LAB_CSV_HEADERS,
  DEFAULT_CSV_FORMAT,
  labCsvMatcher,
  labCsvNumber,
  readLabCsvFields,
  canRememberLabName,
  type LabMarker,
} from '@workspace/shared';
const header = LAB_CSV_HEADERS.join(',');
const csv = (data: string) =>
  parseLabCsv(header + '\n' + data, DEFAULT_CSV_FORMAT);
it('retains the five panel rows and a missing Optimal interval', () => {
  const panel = [
    LAB_CSV_HEADERS.join('\t'),
    'Lipoprotein (a)\tmg/dL\t-\t0 - 30\t0 - 50\t172.2',
    'Apolipoprotein A1 (APOA1)\tmg/dL\t125 - 200\t116 - 209\t110 - 250\t166',
    'Cholesterol, Total\tmg/dL\t160 - 200\t125 - 200\t100 - 200\t228',
    'HDL Cholesterol\tmg/dL\t80 - 100\t60 - 100\t40 - 100\t62',
    'Triglycerides\tmg/dL\t40 - 70\t30 - 90\t30 - 130\t116',
  ].join('\r\n');
  const { rows } = parseLabCsv('\ufeff' + panel, DEFAULT_CSV_FORMAT);
  expect(rows?.map((r) => r.issues)).toEqual([[], [], [], [], []]);
  expect(rows?.[0]).toMatchObject({
    number: 2,
    bands: { optimal: '-' },
    value: '172.2',
  });
  expect(rows?.[2]?.name).toBe('Cholesterol, Total');
});
it('supports case, spaces, reordering, decimal commas, semicolons and quoted delimiters', () => {
  const result = parseLabCsv(
    ' ACTUAL VALUE ; Measurement;Unit;Fair range;Good Range;Optimal Range\n1,25;"A; B";mg/dL;0–4;0,5–3,5;-',
    { ...DEFAULT_CSV_FORMAT, decimal: 'eu' }
  );
  expect(result.rows?.[0]).toMatchObject({
    issues: [],
    name: 'A; B',
    value: '1.25',
    bands: { good: '0.5–3.5' },
  });
  expect(csv('"Cholesterol, Total",mg/dL,,,,0').rows?.[0]).toMatchObject({
    value: '0',
    issues: [],
  });
});
it.each([header.replace('Unit', 'MEASUREMENT'), header.replace('Unit,', '')])(
  'rejects %s',
  (h) =>
    expect(parseLabCsv(h + '\nX,%,,,,4', DEFAULT_CSV_FORMAT).error).toBe(
      'headers'
    )
);
it('preserves bad cells, misplaced columns and row numbers for repair', () => {
  const rows = csv(
    'A,%,,,,62\nB,%,80–105,60–100,40–100,67\nC,%,,,,x\nD,%,,,,1,2\nE,%,,,\nF,%,,,,2'
  ).rows;
  expect(rows?.map((r) => r.issues)).toEqual([
    [],
    ['ranges'],
    ['number'],
    ['columns'],
    ['columns', 'number'],
    [],
  ]);
  expect(rows?.[3]).toMatchObject({
    number: 5,
    cells: ['D', '%', '', '', '', '1', '2'],
  });
  expect(rows?.[2]?.value).toBe('x');
});
it('flags malformed quotes, empty files and over-limit panels', () => {
  expect(csv('A,%,,,,"bad').rows?.[0]?.issues).toContain('quotes');
  expect(csv('').error).toBe('empty');
  expect(csv('A,%,,,,1\n'.repeat(201)).error).toBe('limit');
});
it.each([
  '-',
  '',
  ' ',
  'NaN',
  'Infinity',
  '9x',
  '0x12',
  '1e2',
  '2.2.4',
  '1,2,3',
  '1.0000000000000001',
  '9007199254740993',
  '=4',
  '<1',
])('never guesses numeric %s', (s) => expect(labCsvNumber(s, 'us')).toBeNull());
it('respects the explicit convention for ambiguous numbers', () => {
  expect(labCsvNumber('1,234', 'eu')).toBe(1.234);
  expect(labCsvNumber('1,234', 'us')).toBe(1234);
});
it('distinguishes exact, suggestion, ambiguous, saved, stale and unknown names', () => {
  const match = labCsvMatcher([], {}, []);
  expect(match('lipoprotein (a)')).toMatchObject({
    kind: 'suggestion',
    target: { key: 'lipoprotein_a' },
  });
  expect(match('Lipoprotein(a)')).toMatchObject({ kind: 'exact' });
  expect(match('Something new').kind).toBe('unknown');
  const markers: LabMarker[] = [
    {
      markerId: 'id',
      id: 'custom:id',
      name: 'Lipoprotein(a)',
      markerKey: null,
      latest: null,
      unit: 'g',
      ref_range_high: null,
      ref_range_low: null,
      ref_range_unit: 'g',
    },
  ];
  const saved = [
    {
      source_name: 'Lipoprotein(a)',
      normalized_name: 'lipoprotein(a)',
      marker_key: null,
      custom_marker_id: 'id',
    },
  ];
  expect(labCsvMatcher(markers, {}, [])('Lipoprotein(a)').kind).toBe(
    'ambiguous'
  );
  expect(labCsvMatcher(markers, {}, saved)('Lipoprotein(a)')).toMatchObject({
    kind: 'saved',
    target: { id: 'id' },
  });
  expect(labCsvMatcher([], {}, saved)('Lipoprotein(a)').kind).toBe('stale');
});

it('keeps small values in decimal notation, including a leading zero or omitted integer', () => {
  expect(csv('X,%,,,,"0,125"').rows?.[0]).toMatchObject({
    value: '0.125',
    issues: [],
  });
  expect(labCsvNumber('.125', 'eu')).toBe(0.125);
  expect(csv('X,%,,,,0.0000001').rows?.[0]?.value).toBe('0.0000001');
});
it('uses the selected convention for values and range endpoints and flags ambiguity', () => {
  const text = header + '\nX,%,,,0–1.234,1.234';
  expect(parseLabCsv(text, DEFAULT_CSV_FORMAT).needsDecimalChoice).toBe(true);
  expect(csv('X,%,,,0–1.234,1').needsDecimalChoice).toBe(true);
  expect(
    parseLabCsv(text, { ...DEFAULT_CSV_FORMAT, decimal: 'eu' }).rows?.[0]
  ).toMatchObject({ value: '1234', bands: { fair: '0–1234' } });
  expect(
    parseLabCsv(text, { ...DEFAULT_CSV_FORMAT, decimal: 'us' }).rows?.[0]
  ).toMatchObject({ value: '1.234', bands: { fair: '0–1.234' } });
});
it('tracks original physical lines after blank lines and quoted multiline records', () => {
  expect(
    csv('X,%,,,,1\n\n"Y\nZ",%,,,,2\nA,%,,,,b').rows?.map((r) => r.number)
  ).toEqual([2, 4, 6]);
});
it('bounds excess columns before building the review', () => {
  expect(csv('A,%,,,,1' + ','.repeat(1000)).error).toBe('columns');
});

it('does not send absorbed rows or shifted columns as alias candidates', () => {
  for (const text of [
    '"X,%,,,,5\nHDL,mg/dL,,,,6',
    'HDL,mg/dL,,,,5,8',
    '"X\nZ",%,,,,5',
  ]) {
    const row = csv(text).rows?.[0];
    expect(row).toBeDefined();
    expect(canRememberLabName(row!)).toBe(false);
  }
  expect(
    canRememberLabName(csv('"Cholesterol, Total",mg/dL,,,,228').rows![0]!)
  ).toBe(true);
});

it.each(['\n', '\r\n', '\r'])(
  'uses the same header after leading blank lines with %j',
  (newline) => {
    const text = ['\ufeff', '  ', header, 'X,%,,,,1', '', 'Y,%,,,,2'].join(
      newline
    );
    expect(parseLabCsv(text, DEFAULT_CSV_FORMAT).rows).toMatchObject([
      { name: 'X', number: 4, value: '1', issues: [] },
      { name: 'Y', number: 6, value: '2', issues: [] },
    ]);
  }
);
it.each([
  ['us', 1234],
  ['eu', 1.234],
] as const)(
  'preserves %s when correcting source fields',
  (decimal, expected) => {
    const row = parseLabCsv(header + '\nX,%,,,"0–1,234*","1,234*"', {
      ...DEFAULT_CSV_FORMAT,
      decimal,
    }).rows![0]!;
    expect(row.issues).toContain('number');
    const edited = readLabCsvFields(
      {
        value: row.source.value.slice(0, -1),
        bands: {
          ...row.source.bands,
          fair: row.source.bands.fair.slice(0, -1),
        },
        high: '1,234',
      },
      row.decimal
    );
    expect(edited).toMatchObject({
      numeric: expected,
      bands: { fair: '0–' + expected },
      high: String(expected),
      ambiguousNumber: false,
    });
  }
);
it('lists both spaced and compact candidates for a name collision', () => {
  const custom = {
    markerId: 'id',
    id: 'custom:id',
    name: 'Lipoprotein (a)',
    markerKey: null,
    latest: null,
    unit: 'mg/dL',
    ref_range_high: null,
    ref_range_low: null,
    ref_range_unit: 'mg/dL',
  };
  expect(labCsvMatcher([custom], {}, [])('Lipoprotein (a)')).toMatchObject({
    kind: 'ambiguous',
    candidates: [
      { kind: 'builtin', key: 'lipoprotein_a' },
      { kind: 'custom', id: 'id' },
    ],
  });
});

const exportLayout = [
  ',,,,,"Jun 12, 2026, 8:45 AM PDT"',
  '"Exported: Jun 13, 2026",Unit,Optimal,Good,Fair,Panel A',
  'Group A,,,,,',
  'Test A,mg/dL,20-30,10-40,0-50,25',
  'Group B,,,,,',
  'Test B,,10-15,8-20,5-30,12',
  'Test C,mg/dL,-,0-40,-,<4',
].join('\r\n');
it('suggests a confirmed mapping from the four labels and sample columns without treating metadata as measurements', () => {
  const result = parseLabCsv(exportLayout, DEFAULT_CSV_FORMAT);
  expect(result.layout).toMatchObject({
    headerLine: 2,
    columns: [0, 1, 2, 3, 4, 5],
    needsConfirmation: true,
  });
  expect(result.sections).toEqual([
    { line: 3, name: 'Group A' },
    { line: 5, name: 'Group B' },
  ]);
  expect(result.rows).toMatchObject([
    { number: 4, name: 'Test A', section: 'Group A', value: '25', issues: [] },
    {
      number: 6,
      name: 'Test B',
      section: 'Group B',
      unit: '',
      issues: ['unit'],
    },
    {
      number: 7,
      name: 'Test C',
      section: 'Group B',
      value: '<4',
      issues: ['number'],
    },
  ]);
  const all = parseLabCsv(exportLayout, DEFAULT_CSV_FORMAT, {
    useSections: false,
  });
  expect(all.rows).toHaveLength(5);
  expect(all.rows?.[0]).toMatchObject({
    number: 3,
    name: 'Group A',
    issues: ['unit', 'number'],
  });
});
it.each(['Marker', 'Test', 'Biomarker', 'Analyte'])(
  'accepts common aliases, including %s, in any order',
  (label) => {
    const parsed = parseLabCsv(
      'Reading,Units,Good,Fair,Optimal,' + label + '\n1,%,0-3,0-4,0-2,X',
      DEFAULT_CSV_FORMAT
    );
    expect(parsed.layout.needsConfirmation).toBe(false);
    expect(parsed.rows?.[0]).toMatchObject({
      value: '1',
      unit: '%',
      name: 'X',
      bands: { optimal: '0-2', good: '0-3', fair: '0-4' },
    });
  }
);
it('stops scanning after the twentieth record, including when the delimiter changes after metadata', () => {
  const content = 'Test;Unit;Optimal;Good;Fair;Result\nX;%;0-1;0-2;0-4;1';
  const found = parseLabCsv(
    'metadata\n'.repeat(19) + content,
    DEFAULT_CSV_FORMAT
  );
  expect(found.layout.headerLine).toBe(20);
  expect(found.rows?.[0]).toMatchObject({ name: 'X', number: 21 });
  expect(
    parseLabCsv('metadata\n'.repeat(20) + content, DEFAULT_CSV_FORMAT).error
  ).toBe('headers');
});
it('preserves physical source lines with quoted multiline metadata and subsequent blank lines', () => {
  const r = parseLabCsv(
    '\ufeff"note\ncontinued"\n\n' + header + '\n\nX,%,,,,3',
    DEFAULT_CSV_FORMAT
  );
  expect(r.layout.headerLine).toBe(4);
  expect(r.rows?.[0]?.number).toBe(6);
});
it('keeps identical column titles distinct and requires a unique result selection', () => {
  const text =
    'Measurement,Unit,Optimal,Good,Fair,Value,Value\nX,%,,,,5,9\nY,%,,,,3';
  const parse = (columns?: number[]) =>
    parseLabCsv(text, DEFAULT_CSV_FORMAT, { columns });
  expect(parse().error).toBe('headers');
  expect(parse().layout.columns[5]).toBe(-1);
  for (const invalid of [1, 7, -1, 1.1])
    expect(parse([0, 1, 2, 3, 4, invalid]).error).toBe('headers');
  const selected = parse([0, 1, 2, 3, 4, 6]);
  expect(selected.layout.needsConfirmation).toBe(true);
  expect(selected.rows).toMatchObject([
    { name: 'X', value: '9', issues: [] },
    { name: 'Y', issues: ['columns', 'number'] },
  ]);
});
it('offers manual mapping when the labels are unfamiliar and does not infer from two numeric or two textual columns', () => {
  const text = 'A,B,C,D,E,F\nX,%,,,,3';
  expect(parseLabCsv(text, DEFAULT_CSV_FORMAT).error).toBe('headers');
  expect(
    parseLabCsv(text, DEFAULT_CSV_FORMAT, {
      headerLine: 1,
      columns: [0, 1, 2, 3, 4, 5],
    }).rows?.[0]?.name
  ).toBe('X');
  for (const row of ['4,%,,,,7', 'X,%,,,,bad']) {
    expect(
      parseLabCsv('A,Unit,Good,Fair,Optimal,F\n' + row, DEFAULT_CSV_FORMAT)
        .error
    ).toBe('headers');
  }
});
it('does not hide a bad result or any unselected column as a section', () => {
  const r = parseLabCsv(
    header + ',Extra\nX,,,,,,keep\nY,,1-2,,,',
    DEFAULT_CSV_FORMAT
  );
  expect(r.sections).toHaveLength(0);
  expect(r.rows).toHaveLength(2);
  expect(r.layout.needsConfirmation).toBe(true);
});
it('ignores separator-only records without losing physical line numbers or capacity', () => {
  const blank = ',, ,,,\n';
  const source =
    blank.repeat(20) + header + '\n' + 'X,%,,,,3\n'.repeat(200) + blank;
  const file = parseLabCsv(source, DEFAULT_CSV_FORMAT);
  expect(file.layout.headerLine).toBe(21);
  expect(file.rows).toHaveLength(200);
  expect(file.rows?.[0]?.number).toBe(22);
});
it('does not infer a marker from duplicate headings with extra spaces', () => {
  const parsed = parseLabCsv(
    'actual   value,Unit,Optimal,Good,Fair,Actual Value\nNegative,%,,,,3',
    DEFAULT_CSV_FORMAT
  );
  expect(parsed.layout.columns[0]).toBe(-1);
});
it('uses merge aliases for matching but honors a more specific CSV choice', () => {
  const merged = [
    {
      alias_name: null,
      alias_marker_key: 'hdl',
      marker_key: 'ldl',
      custom_marker_id: null,
    },
  ];
  const saved = [
    {
      source_name: 'HDL Cholesterol',
      normalized_name: 'hdl cholesterol',
      marker_key: 'hba1c',
      custom_marker_id: null,
    },
  ];
  expect(
    labCsvMatcher([], { hdl: 'HDL(test)' }, [], merged)('HDL (test)')
  ).toMatchObject({ kind: 'suggestion', target: { key: 'ldl' } });
  expect(labCsvMatcher([], {}, [], merged)('HDL Cholesterol')).toMatchObject({
    target: { key: 'ldl' },
  });
  expect(labCsvMatcher([], {}, saved, merged)('HDL Cholesterol')).toMatchObject(
    { kind: 'saved', target: { key: 'hba1c' } }
  );
});
