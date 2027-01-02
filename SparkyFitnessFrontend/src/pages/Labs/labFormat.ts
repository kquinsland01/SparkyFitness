import { formatTimeOfDayString } from '@/utils/timeFormatters';
import { parseLabValue } from '@workspace/shared';

// A formatted value is also what a field is prefilled with, so it must parse
// back unchanged: no grouping ("250,000" would read as 250), Latin digits
// whatever the locale, and significant digits rather than a fixed number of
// decimals, so a very small value is not rounded to 0.
const NUMBER_FORMAT = new Intl.NumberFormat(undefined, {
  maximumSignificantDigits: 15,
  useGrouping: false,
  numberingSystem: 'latn',
});

/** A lab number with the decimals it was entered with, in the browser locale. */
export const labNumber = (value: number): string => NUMBER_FORMAT.format(value);

// Keep strict range endpoints distinguishable from nearly equal results.
export const labEditNumber = (value: number): string => {
  const display = labNumber(value);
  return parseLabValue(display) === value ? display : String(value);
};

/**
 * The number a field holds: the number it was filled in with while it still
 * shows that number's formatted text, so an untouched value is saved exactly,
 * else the parsed text (null when it is not a number).
 */
export const exactLabValue = (
  text: string,
  original: number | null | undefined
): number | null =>
  original != null && text.trim() === labEditNumber(original)
    ? original
    : parseLabValue(text);

/** A range bound field: empty is "no bound", junk is invalid. */
export const exactRangeBound = (
  text: string,
  original: number | null | undefined
): { ok: true; value: number | null } | { ok: false } => {
  if (text.trim() === '') return { ok: true, value: null };
  const value = exactLabValue(text, original);
  return value === null ? { ok: false } : { ok: true, value };
};

export const formatLabValue = (value: number, unit: string): string =>
  unit ? `${labEditNumber(value)} ${unit}` : labEditNumber(value);

/** "4 - 5.6 %", "≤ 200 mg/dL", "≥ 40 mg/dL", or null with no range. */
export const formatLabRange = (
  low: number | null | undefined,
  high: number | null | undefined,
  unit: string
): string | null => {
  const suffix = unit ? ` ${unit}` : '';
  if (low != null && high != null)
    return `${labEditNumber(low)} - ${labEditNumber(high)}${suffix}`;
  if (high != null) return `≤ ${labEditNumber(high)}${suffix}`;
  if (low != null) return `≥ ${labEditNumber(low)}${suffix}`;
  return null;
};

// Older entries can carry both a numeric bound and a text qualifier.
export const labResultText = (result: {
  value_text?: string | null;
  value_numeric?: number | null;
  unit?: string;
}): string =>
  [
    result.value_text,
    result.value_numeric == null
      ? result.unit
      : formatLabValue(result.value_numeric, result.unit ?? ''),
  ]
    .filter(Boolean)
    .join(' ');

/** Collection times are wall-clock readings, never instants to convert. */
export const formatLabTime = (
  value: string | null | undefined,
  preference: string
) => (value ? formatTimeOfDayString(value, preference) : '');
