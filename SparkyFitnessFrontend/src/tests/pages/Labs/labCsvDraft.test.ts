import {
  parseLabCsv,
  DEFAULT_CSV_FORMAT,
  LAB_CSV_HEADERS,
} from '@workspace/shared';
import {
  csvCollectionTime,
  csvDraft,
  prepareRow,
} from '@/pages/Labs/labReportDraft';

it.each([
  ['us', 1234],
  ['eu', 1.234],
] as const)(
  'edits source literals using the selected %s format throughout review',
  (decimal, expected) => {
    const text =
      LAB_CSV_HEADERS.join(',') +
      '\nHDL Cholesterol,mg/dL,,"0 - 1,234","0 - 1,234*","1,234*"';
    const { rows } = parseLabCsv(text, { ...DEFAULT_CSV_FORMAT, decimal });
    const [row] = csvDraft(rows!, [], {}, []);
    expect(row?.bands.good).toBe('0 - 1,234');
    expect(
      prepareRow({
        ...row!,
        value: row!.value.slice(0, -1),
        bands: { ...row!.bands, fair: row!.bands.fair.slice(0, -1) },
        high: '1,234',
      })
    ).toMatchObject({
      result: {
        value_numeric: expected,
        ref_range_high: expected,
        ranges: { good: { high: expected }, fair: { high: expected } },
      },
    });
  }
);

it.each(['0x12', '1.0000000000000001', '1e-9'])(
  'rejects invalid or lossy reference bounds in CSV review (%s)',
  (low) => {
    const { rows } = parseLabCsv(
      LAB_CSV_HEADERS.join(',') + '\nHDL Cholesterol,mg/dL,,,,62',
      DEFAULT_CSV_FORMAT
    );
    const [row] = csvDraft(rows!, [], {}, []);
    expect(prepareRow({ ...row!, low, high: '20' }).error).toBe('range');
    expect(prepareRow({ ...row!, high: low }).error).toBe('range');
  }
);

it('only offers a single aligned timestamp for the chosen collection', () => {
  const file = 'Test,Unit,Optimal,Good,Fair,Value,Value\nX,%,,,,4,5';
  const preview = (preamble: string, column: number) =>
    parseLabCsv(preamble + '\n' + file, DEFAULT_CSV_FORMAT, {
      columns: [0, 1, 2, 3, 4, column],
    });
  const dates = ',,,,,2026-06-01 08:30,2026-06-02 15:05';
  expect(csvCollectionTime(preview(dates, 6))).toMatchObject({
    date: '2026-06-02',
    time: '15:05',
  });
  expect(csvCollectionTime(preview(dates, 5))).toMatchObject({
    date: '2026-06-01',
    time: '08:30',
  });
  expect(csvCollectionTime(preview(dates + '\n' + dates, 5))).toBeUndefined();
  expect(
    csvCollectionTime(preview(',,,,,Exported: 2026-06-01 08:30,', 5))
  ).toBeUndefined();
});

it('preserves wall clocks and excludes unrelated timestamps and invalid dates', () => {
  const read = (s: string) =>
    csvCollectionTime(
      parseLabCsv(
        s + '\n' + LAB_CSV_HEADERS.join(',') + '\nX,%,,,,3',
        DEFAULT_CSV_FORMAT
      )
    );
  expect(read(',,,,,2026-03-08 02:30 UTC')).toMatchObject({
    date: '2026-03-08',
    time: '02:30',
  });
  expect(read('Exported:,,,,,2026-06-01 08:30')).toBeUndefined();
  expect(read(',,,,,002-06-01 08:30')).toBeUndefined();
  expect(read(',,,,,2026-02-29 08:30')).toBeUndefined();
  expect(read(',,,,,"June 1, 26, 1:10 PM"')).toBeUndefined();
  expect(read(',,,,,"June 1, 2026, 12:10 AM"')).toMatchObject({
    time: '00:10',
  });
});

it('saves an explicitly chosen new marker even when the source has a merge alias', () => {
  const { rows } = parseLabCsv(
    LAB_CSV_HEADERS.join(',') + '\nReclaimed,mg/dL,,,,7',
    DEFAULT_CSV_FORMAT
  );
  const [row] = csvDraft(
    rows!,
    [],
    {},
    [],
    [
      {
        alias_name: 'Reclaimed',
        alias_marker_key: null,
        marker_key: 'hdl',
        custom_marker_id: null,
      },
    ]
  );
  expect(row?.marker).toMatchObject({ kind: 'builtin', key: 'hdl' });
  expect(
    prepareRow({ ...row!, marker: { kind: 'new', name: 'Reclaimed' } })
  ).toMatchObject({
    result: { custom_marker_name: 'Reclaimed', explicit_marker: true },
  });
});
