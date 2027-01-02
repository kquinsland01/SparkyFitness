import { sameLabRangeUnit, updateLabReportBodySchema } from '@workspace/shared';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  labRangeAt,
  labRangeSnapshotSchema,
  parseLabInterval as parseRange,
  parseLabRanges,
  createLabReportBodySchema,
} from '@workspace/shared';
const bounds = ([optimal = '', good = '', fair = '']: string[]) =>
  parseLabRanges('x', { optimal, good, fair });
const classify = (ranges: ReturnType<typeof bounds>, value: number) => {
  const match = labRangeAt(ranges, value);
  return match === null
    ? -1
    : ['optimal', 'good', 'fair', 'outside', 'gap'].indexOf(match);
};
for (const raw of ['', ' - ', '  '])
  test('missing ' + raw, () => assert.equal(parseRange(raw), null));
for (const [s, l, h] of [
  ['40 - 100', 40, 100],
  ['40–100', 40, 100],
  ['40—100', 40, 100],
  ['-3--1', -3, -1],
  ['−0.5 – +1.25', -0.5, 1.25],
  ['0-0', 0, 0],
  ['.1-1', 0.1, 1],
  ['\t 2.50 - 2.60 ', 2.5, 2.6],
] as const) {
  test(s, () => {
    const p = parseRange(s);
    assert.ok(p);
    assert.deepEqual(
      [p.low, p.high, p.lowInclusive, p.highInclusive],
      [l, h, true, true]
    );
    assert.equal(classify(bounds([s, '', '']), l), 0);
    assert.equal(classify(bounds([s, '', '']), h), 0);
  });
}
for (const [op, expected] of [
  ['<', [0, -1, -1]],
  ['>', [-1, -1, 0]],
  ['<=', [0, 0, -1]],
  ['≤', [0, 0, -1]],
  ['>=', [-1, 0, 0]],
  ['≥', [-1, 0, 0]],
] as const) {
  for (const n of [-10.1, 0, 100])
    test(op + n, () => {
      const model = bounds([op + ' ' + n, '', '']);
      assert.ok(model);
      assert.deepEqual(
        [n - 0.1, n, n + 0.1].map((x) => classify(model, x)),
        expected
      );
    });
}
for (const bad of [
  '1',
  'N/A',
  '5 -',
  '- 1',
  '>',
  '>= =4',
  '> = 2',
  '=>2',
  '10-2',
  '1 .. 2',
  '--2--1',
  '1–2–3',
  '<0 mg/dL',
  '40..2-50',
  '≥Infinity',
  '<NaN',
  '0xA-100',
  '1e3-1000',
  '5-6x',
  '<1.2.3',
  '<' + '9'.repeat(310),
  '<.' + '0'.repeat(350) + '1',
  '>1\n<2',
  '1.2 - 1.1',
  '< 90.',
  '1,000 - 2,000',
]) {
  test('reject ' + bad.slice(0, 24), () => {
    assert.throws(() => parseRange(bad));
    assert.throws(() => bounds(['', bad, '']));
  });
}
function results(bands: string[], values: number[], want: number[]) {
  const model = bounds(bands);
  assert.deepEqual(
    model
      ? labRangeSnapshotSchema.parse(JSON.parse(JSON.stringify(model)))
      : null,
    model
  );
  assert.deepEqual(
    values.map((x) => classify(model, x)),
    want
  );
}
test('identical upper bounds', () =>
  results(
    ['80-100', '60-100', '40-100'],
    [39, 40, 59, 60, 62, 79, 80, 100, 101],
    [3, 2, 2, 1, 1, 1, 0, 0, 3]
  ));
test('separate with gaps', () =>
  results(
    ['80-100', '60-79', '40-59'],
    [39, 40, 59, 59.5, 60, 79, 79.5, 80, 100, 101],
    [3, 2, 2, 4, 1, 1, 4, 0, 0, 3]
  ));
test('missing optimal', () =>
  results(['-', '0 - 30', '0 - 50'], [0, 30, 31, 172.2], [1, 1, 2, 3]));
test('a lone Fair interval cannot establish the layout outside its bounds', () => {
  results(['', '', '40-59'], [50, 80], [2, -1]);
  results(['', '60-79', '40-59'], [50, 80], [2, -1]);
  results(['80-100', '60-79', '40-59'], [50, 80], [2, 0]);
});

test('a supplied range needs a unit even when an edit omits the result unit', () => {
  const labels = { optimal: '1-2', good: '', fair: '' };
  assert.throws(() => parseLabRanges(' ', labels));
  assert.equal(parseLabRanges('', { optimal: '-', good: '', fair: '' }), null);
  const ranges = { ...parseLabRanges('x', labels), unit: '' };
  assert.equal(labRangeSnapshotSchema.safeParse(ranges).success, false);
  assert.equal(
    updateLabReportBodySchema.safeParse({
      revision: 1,
      results: [{ marker_key: 'hdl', value_numeric: 1, ranges }],
    }).success,
    false
  );
});

test('missing middle', () => results(['0-5', '', '0-10'], [4, 6], [0, 2]));
test('no fallback', () => results(['', '', ''], [0, 100], [-1, -1]));
test('one-sided nested', () =>
  results(['> 4', '>= 4', '>1'], [1, 4, 5], [3, 1, 0]));
test('exclusive adjacent', () =>
  results(['< 40', '40-80', '>80'], [39.9, 40, 80, 80.1], [0, 1, 1, 2]));
test('both open omit point', () =>
  results(['< 40', '>40', ''], [39.99, 40, 40.1], [0, 4, 1]));
test('unassigned outside missing Fair', () =>
  results(['10–20', '30–40', ''], [5, 25, 45], [-1, 4, -1]));
for (const bands of [
  ['>=4', '>4', ''],
  ['<=4', '<4', ''],
  ['0-5', '5-9', ''],
  ['20-40', '30-80', '10-90'],
  ['5-7', '0-9', '11-12'],
])
  test('invalid topology ' + bands.join('/'), () =>
    assert.throws(() => bounds(bands))
  );

test('rejects inconsistent labels, unsupported units and qualitative readings', () => {
  const ranges = bounds(['', '0-30', '0-50']);
  assert.ok(ranges?.good);
  const tampered = { ...ranges, good: { ...ranges.good, high: 31 } };
  assert.equal(labRangeSnapshotSchema.safeParse(tampered).success, false);
  const body = {
    client_request_id: '8be7df53-46a0-4883-9f7f-870e3400d3c7',
    entry_date: '2026-02-01',
  };
  const row = { marker_key: 'hdl', unit: 'x', ranges, value_numeric: 5 };
  for (const change of [
    { ranges: tampered },
    { unit: 'mmol/L' },
    { value_numeric: null, value_text: 'Negative' },
    { original_ranges: ranges },
  ]) {
    assert.equal(
      createLabReportBodySchema.safeParse({
        ...body,
        results: [{ ...row, ...change }],
      }).success,
      false
    );
  }
  assert.ok(
    createLabReportBodySchema.safeParse({ ...body, results: [row] }).success
  );
});
test('keeps labels and rejects ambiguous comma decimals and partial numbers', () => {
  assert.equal(parseRange('  2.20 – 7.00  ')?.label, '2.20 – 7.00');
  for (const raw of ['3,5-7,5', '>3e2', '1\u0000-3', '0.3% - 5%'])
    assert.throws(() => parseRange(raw));
});

test('rejects cutoffs changed by decimal rounding, preserving equivalent spellings', () => {
  for (const raw of [
    '0.10000000000000001-0.1',
    '>9007199254740993',
    '1.0000000000000001-1',
  ])
    assert.throws(() => parseRange(raw));
  for (const raw of [
    '<.00000001',
    '-1.00000-+0002.00',
    '<1000000000000000000000',
    '-0-0',
  ])
    assert.ok(parseRange(raw));
});
test('requires a unit for newly appended rows with unit-specific ranges', () => {
  const ranges = bounds(['', '1-2', '0-3']);
  const row = { marker_key: 'hdl', value_numeric: 1, ranges };
  assert.equal(
    updateLabReportBodySchema.safeParse({ revision: 1, results: [row] })
      .success,
    false
  );
  assert.ok(
    updateLabReportBodySchema.safeParse({
      revision: 1,
      results: [{ ...row, id: '8be7df53-46a0-4883-9f7f-870e3400d3c7' }],
    }).success
  );
  assert.equal(sameLabRangeUnit('', ' '), false);
  assert.ok(sameLabRangeUnit('mEq/L', 'mmol/L', 'sodium'));
  assert.equal(sameLabRangeUnit('mEq/L', 'mmol/L', 'calcium'), false);
  assert.ok(sameLabRangeUnit('mg/dL', 'mg/dl'));
  assert.ok(sameLabRangeUnit('µIU/mL', 'mIU/L'));
  assert.ok(sameLabRangeUnit('IU/L', 'U/L'));
  assert.ok(sameLabRangeUnit('ng/mL', 'μg/L'));
  assert.equal(sameLabRangeUnit('µIU/mL', 'MIU/L'), false);
  assert.ok(sameLabRangeUnit('10³/µL', '10^3/uL'));
  assert.ok(sameLabRangeUnit('10⁶/µL', 'M/uL'));
  assert.ok(sameLabRangeUnit('mL/min/1.73m²', 'ml/min/1.73m^2'));
  assert.equal(sameLabRangeUnit('m/uL', '10⁶/µL'), false);
  assert.equal(sameLabRangeUnit('10³/µL', '10⁶/µL'), false);
  assert.ok(sameLabRangeUnit('ml/min', 'mL/min'));
  assert.equal(sameLabRangeUnit('mL', 'ML'), false);
  assert.equal(sameLabRangeUnit('mIU/L', 'MIU/L'), false);
  assert.ok(sameLabRangeUnit('µg / L', 'ug/L'));
});
