import { savedRow, prepareRow } from '@/pages/Labs/labReportDraft';
import type { LabResultResponse } from '@workspace/shared';
import { result } from './labsTestKit';
import { formatLabTime } from '@/pages/Labs/labFormat';
import { parseLabValue } from '@workspace/shared';
import {
  exactLabValue,
  labEditNumber,
  labResultText,
  formatLabRange,
  formatLabValue,
  labNumber,
} from '@/pages/Labs/labFormat';
import { readFileAsBase64 } from '@/utils/documentFile';

describe('labFormat', () => {
  it('keeps the decimals a value was entered with', () => {
    expect(labNumber(5.6)).toBe('5.6');
    expect(labNumber(0.1 + 0.2)).toBe('0.3');
    // No grouping separator, so a prefilled value parses back unchanged.
    expect(labNumber(250000)).toBe('250000');
    expect(labNumber(1000)).toBe('1000');
  });

  it('keeps small values and parses every formatted value back', () => {
    expect(labNumber(1e-10)).toBe('0.0000000001');
    expect(labNumber(4e-11)).toBe('0.00000000004');
    for (const value of [1e-10, 4e-11, 0.0000004, 5.6, 250000, 123.456789]) {
      expect(parseLabValue(labNumber(value))).toBe(value);
    }
    expect(formatLabValue(130, 'mg/dL')).toBe('130 mg/dL');
    expect(formatLabValue(5, '')).toBe('5');
  });

  it('writes a range as a span, an upper limit or a lower limit', () => {
    expect(formatLabRange(4, 5.6, '%')).toBe('4 - 5.6 %');
    expect(formatLabRange(null, 200, 'mg/dL')).toBe('≤ 200 mg/dL');
    expect(formatLabRange(40, null, 'mg/dL')).toBe('≥ 40 mg/dL');
    expect(formatLabRange(null, null, '%')).toBeNull();
  });

  it('reads a file as base64 without the data URL prefix', async () => {
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' });
    expect(await readFileAsBase64(file)).toBe('aGVsbG8=');
  });
});

it('formats the collection clock without shifting it to another zone', () => {
  expect(formatLabTime('18:30', 'h:mm A')).toBe('6:30 PM');
  expect(formatLabTime('18:30', 'HH:mm')).toBe('18:30');
  expect(formatLabTime(null, 'HH:mm')).toBe('');
});

it('preserves text qualifiers and units', () => {
  expect(
    labResultText(result({ value_text: '<', value_numeric: 5, unit: 'mg/L' }))
  ).toBe('< 5 mg/L');
  expect(
    labResultText(
      result({ value_text: 'Trace', value_numeric: null, unit: 'mg/L' })
    )
  ).toBe('Trace mg/L');
});
it('keeps edits distinct from values just below a boundary', () => {
  const below = 29.999999999999996;
  expect(labEditNumber(below)).toBe(String(below));
  expect(formatLabValue(below, 'u')).toBe(String(below) + ' u');
  expect(formatLabRange(below, null, 'u')).toBe('≥ ' + String(below) + ' u');
  expect(exactLabValue('30', below)).toBe(30);
});

it('keeps printed bounds when filling the first unit and reviews qualifiers before numbers', () => {
  const saved = {
    id: 'result',
    marker_key: 'glucose',
    unit: '',
    value_text: '<',
    value_numeric: 2,
    ref_range_low: 1,
    ref_range_high: 5,
  } as LabResultResponse;
  const row = savedRow(saved, [], {});
  const { result } = prepareRow({ ...row, unit: 'mg/dL' });
  expect(result).toMatchObject({ ref_range_low: 1, ref_range_high: 5 });
  expect(labResultText(result!)).toBe('< 2 mg/dL');
});
