import { useTranslation } from 'react-i18next';
import {
  LAB_TIERS,
  labRangeAt,
  sameLabRangeUnit,
  type LabRangeSnapshot,
  type LabTier,
} from '@workspace/shared';
import { useTierLabels } from './useTierLabels';

const colors = {
  optimal: 'bg-emerald-500',
  good: 'bg-yellow-400',
  fair: 'bg-orange-400',
  outside: 'bg-red-500',
  gap: 'bg-slate-300 dark:bg-slate-600',
};

export function ReportRangeNotice() {
  const { t } = useTranslation();
  return (
    <p className="text-xs text-muted-foreground">
      {t(
        'labs.report.disclaimer',
        'Values and ranges come from your report. Sparky does not set the ranges or interpret the values.'
      )}
    </p>
  );
}

type Props = {
  ranges?: LabRangeSnapshot | null;
  value: number | null | undefined;
  unit?: string;
  markerKey?: string | null;
  qualified?: boolean;
};

// Boundaries split a linear domain into constant-colour segments. Evaluate the
// actual value separately, since a strict endpoint can belong to neither side.
export default function LabRangeBar({
  ranges,
  value,
  qualified,
  markerKey,
  unit = '',
}: Props) {
  const labels = useTierLabels();
  if (
    !ranges ||
    value == null ||
    !Number.isFinite(value) ||
    !sameLabRangeUnit(unit, ranges.unit, markerKey)
  )
    return null;
  const tiers = LAB_TIERS.filter((tier) => ranges[tier]);
  if (!tiers.length) return null;
  // A bound such as "<5" is not a measured point. Keep the report's
  // labels visible without assigning a tier or plotting the bound.
  if (qualified)
    return (
      <ul className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
        {tiers.map((key) => (
          <li key={key}>
            {labels[key]} {ranges[key]?.label}
          </li>
        ))}
      </ul>
    );
  const ticks = tiers
    .flatMap((key) => [ranges[key]?.low, ranges[key]?.high])
    .filter((v): v is number => v != null);
  const min = Math.min(value, ...ticks),
    max = Math.max(value, ...ticks);
  const padding = (max - min || Math.abs(value) || 1) * 0.1;
  const start = min - padding,
    end = max + padding;
  const width = end - start;
  const match = labRangeAt(ranges, value) ?? 'gap';
  const edges = [start, ...new Set(ticks.sort((a, b) => a - b)), end];
  const position = (x: number) => ((x - start) / width) * 100;
  const title =
    [String(value), unit].filter(Boolean).join(' ') + ' · ' + labels[match];
  const drawable =
    Number.isFinite(width) &&
    start < min &&
    end > max &&
    edges.slice(1).every((right, i) => {
      const left = edges[i] ?? start;
      const middle = left + (right - left) / 2;
      return middle > left && middle < right;
    });
  return (
    <div className="my-2 space-y-2 text-xs">
      <p className="font-medium">{labels[match]}</p>
      {drawable ? (
        <div
          className="relative flex h-2 w-full rounded-full bg-muted"
          dir="ltr"
          role="img"
          aria-label={title}
        >
          {edges.slice(1).map((right, i) => {
            const left = edges[i] ?? start;
            const tier = labRangeAt(ranges, left + (right - left) / 2) ?? 'gap';
            return (
              <span
                key={i}
                className={
                  colors[tier] +
                  ' first:rounded-l-full last-of-type:rounded-r-full'
                }
                style={{ width: position(right) - position(left) + '%' }}
              />
            );
          })}
          {edges.slice(1, -1).map((tick, i) => {
            const left = edges[i] ?? start;
            const right = edges[i + 2] ?? end;
            const point = labRangeAt(ranges, tick) ?? 'gap';
            if (
              (labRangeAt(ranges, left + (tick - left) / 2) ?? 'gap') ===
                point ||
              (labRangeAt(ranges, tick + (right - tick) / 2) ?? 'gap') === point
            )
              return null;
            return (
              <div
                aria-hidden
                key={tick}
                className={
                  'absolute h-full w-0.5 -translate-x-1/2 ' + colors[point]
                }
                style={{ left: position(tick) + '%' }}
              />
            );
          })}
          <div
            aria-hidden
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground shadow-sm ring-1 ring-foreground/50"
            style={{ left: position(value) + '%' }}
          />
        </div>
      ) : (
        <p>{title}</p>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        {tiers.map((key: LabTier) => (
          <li key={key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className={'size-2 rounded-full ' + colors[key]}
            />
            {labels[key]} {ranges[key]?.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
