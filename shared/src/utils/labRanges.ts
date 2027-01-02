import { sameLabUnit } from './labResults.ts';
import { z } from 'zod';

export const LAB_TIERS = ['optimal', 'good', 'fair'] as const;
export type LabTier = (typeof LAB_TIERS)[number];

const interval = z.strictObject({
  label: z.string().min(1).max(120),
  low: z.number().finite().nullable(),
  high: z.number().finite().nullable(),
  lowInclusive: z.boolean(),
  highInclusive: z.boolean(),
});
type Interval = z.infer<typeof interval>;
const decimal = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`;
const pair = new RegExp(`^(${decimal})[ \\t]*[-–—][ \\t]*(${decimal})$`);
const side = new RegExp(`^(<=|>=|<|>|≤|≥)[ \\t]*(${decimal})$`);

// Compare significant digits and decimal scale with the shortest decimal
// representation of the parsed number. A rounded endpoint can turn a
// reversed interval into a valid-looking one or move a strict cutoff.
function decimalKey(value: string) {
  const [mantissa = '', exp = '0'] = value.toLowerCase().split('e');
  const [integer = '', fraction = ''] = mantissa
    .replace(/^[+-]/, '')
    .split('.');
  const digits = (integer + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  return (
    significant +
    'e' +
    (Number(exp) - fraction.length + digits.length - significant.length)
  );
}

// A missing unit cannot establish the scale of a range.
export function sameLabRangeUnit(
  a: string,
  b: string,
  markerKey?: string | null
) {
  return !!a.trim() && sameLabUnit(a, b, markerKey);
}

function finite(value: string) {
  const n = Number(value);
  if (!Number.isFinite(n) || decimalKey(value) !== decimalKey(String(n)))
    throw new RangeError('invalid_number');
  return n;
}

/** Keep the original label so an edit never rounds a bound or loses a strict comparison. */
export function parseLabInterval(raw: string): Interval | null {
  const label = raw.trim();
  const normalized = label.replaceAll('−', '-');
  if (!normalized || normalized === '-') return null;
  if (label.length > 120) throw new RangeError('invalid_interval');
  const both = pair.exec(normalized);
  if (both) {
    const low = finite(both[1]!);
    const high = finite(both[2]!);
    if (low > high) throw new RangeError('reversed_interval');
    return { label, low, high, lowInclusive: true, highInclusive: true };
  }
  const one = side.exec(normalized);
  if (!one) throw new RangeError('invalid_interval');
  const op = one[1]!;
  const n = finite(one[2]!);
  return op.startsWith('<') || op === '≤'
    ? {
        label,
        low: null,
        high: n,
        lowInclusive: false,
        highInclusive: op !== '<',
      }
    : {
        label,
        low: n,
        high: null,
        lowInclusive: op !== '>',
        highInclusive: false,
      };
}

const snapshot = z.strictObject({
  version: z.literal(1),
  unit: z
    .string()
    .min(1)
    .max(40)
    .refine((value) => !value.includes('\0')),
  optimal: interval.nullable(),
  good: interval.nullable(),
  fair: interval.nullable(),
});
export type LabRangeSnapshot = z.infer<typeof snapshot>;
const lower = (a: Interval) => a.low ?? -Infinity;
const upper = (a: Interval) => a.high ?? Infinity;
const within = (a: Interval, b: Interval) =>
  (lower(a) > lower(b) ||
    (lower(a) === lower(b) && (!a.lowInclusive || b.lowInclusive))) &&
  (upper(a) < upper(b) ||
    (upper(a) === upper(b) && (!a.highInclusive || b.highInclusive)));
const before = (a: Interval, b: Interval) =>
  upper(a) < lower(b) ||
  (upper(a) === lower(b) && !(a.highInclusive && b.lowInclusive));
const parts = (ranges: LabRangeSnapshot) =>
  LAB_TIERS.map((key) => ranges[key]).filter(
    (entry): entry is Interval => !!entry
  );

export function labRangeLayout(ranges: LabRangeSnapshot) {
  const all = parts(ranges);
  if (!all.length) return null;
  if (all.every((item, i) => i === 0 || within(all[i - 1]!, item)))
    return 'nested';
  if (
    all.every((a, i) =>
      all.slice(i + 1).every((b) => before(a, b) || before(b, a))
    )
  )
    return 'separate';
  return null;
}

// Reparse the label at the API boundary. The fields driving the graph must
// describe exactly what the person reviewed, even on a hand-built request.
export const labRangeSnapshotSchema = snapshot.refine(
  (ranges) => {
    if (!labRangeLayout(ranges) || ranges.unit !== ranges.unit.trim())
      return false;
    try {
      return parts(ranges).every((entry) => {
        const parsed = parseLabInterval(entry.label);
        return (
          parsed &&
          parsed.label === entry.label &&
          parsed.low === entry.low &&
          parsed.high === entry.high &&
          parsed.lowInclusive === entry.lowInclusive &&
          parsed.highInclusive === entry.highInclusive
        );
      });
    } catch {
      return false;
    }
  },
  { message: 'invalid_lab_ranges' }
);

export function parseLabRanges(
  unit: string,
  labels: Record<LabTier, string>
): LabRangeSnapshot | null {
  const ranges: LabRangeSnapshot = {
    version: 1,
    unit: unit.trim(),
    optimal: parseLabInterval(labels.optimal),
    good: parseLabInterval(labels.good),
    fair: parseLabInterval(labels.fair),
  };
  if (!parts(ranges).length) return null;
  if (!labRangeLayout(ranges)) throw new RangeError('overlapping_intervals');
  return labRangeSnapshotSchema.parse(ranges);
}

/** Named regions of the supplied intervals. No extrapolation from a partial set. */
export function labRangeAt(
  ranges: LabRangeSnapshot | null,
  x: number
): LabTier | 'gap' | 'outside' | null {
  if (!ranges || !Number.isFinite(x)) return null;
  for (const tier of LAB_TIERS) {
    const p = ranges[tier];
    if (
      p &&
      (x > lower(p) || (x === lower(p) && p.lowInclusive)) &&
      (x < upper(p) || (x === upper(p) && p.highInclusive))
    )
      return tier;
  }
  // One interval alone does not establish whether the tiers are nested.
  if (parts(ranges).length === 1) return null;
  if (labRangeLayout(ranges) === 'separate') {
    const all = parts(ranges);
    if (all.some((p) => upper(p) <= x) && all.some((p) => lower(p) >= x))
      return 'gap';
    return all.length === 3 ? 'outside' : null;
  }
  return ranges.fair ? 'outside' : null;
}
