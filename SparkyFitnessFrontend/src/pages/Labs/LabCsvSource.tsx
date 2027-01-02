import { useTranslation } from 'react-i18next';
import { sameLabRangeUnit, canRememberLabName } from '@workspace/shared';
import { Button } from '@/components/ui/button';
import { MarkerKind } from './LabMarkerSearch';
import { chooseCsvMarker, type ReportRow } from './labReportDraft';

export default function LabCsvSource({
  row,
  expected,
  change,
  review = false,
}: {
  row: ReportRow;
  expected?: string;
  change?: (patch: Partial<ReportRow>) => void;
  review?: boolean;
}) {
  const { t } = useTranslation();
  const { csv, marker, skipped } = row;
  if (!csv) return null;
  const patch = (update: Partial<typeof csv>) =>
    change?.({ csv: { ...csv, ...update } });
  const candidates =
    csv.match.kind === 'ambiguous'
      ? csv.match.candidates
      : csv.match.kind === 'suggestion'
        ? [csv.match.target]
        : [];
  const saved = csv.match.kind === 'saved' || csv.match.kind === 'stale';
  const canMap = canRememberLabName(csv);
  const mismatch =
    expected &&
    row.unit.trim() &&
    !row.text &&
    !sameLabRangeUnit(
      row.unit,
      expected,
      marker?.kind === 'builtin' ? marker.key : null
    );
  return (
    <div className="space-y-2 break-words text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {csv.section && <p className="font-semibold">{csv.section}</p>}
          <span className="text-muted-foreground">
            {t('labs.report.csvRow', 'CSV row {{number}}', {
              number: csv.number,
            })}
          </span>
          <p className="font-medium">
            {csv.name || t('labs.report.noName', 'Missing measurement name')} ·{' '}
            {csv.unit}
          </p>
        </div>
        {!review && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => change?.({ skipped: !skipped })}
          >
            {skipped
              ? t('labs.report.undo', 'Undo skip')
              : t('labs.report.skip', 'Skip row')}
          </Button>
        )}
      </div>
      {!skipped && (
        <>
          {!review && (
            <details className="text-muted-foreground text-xs">
              <summary className="cursor-pointer">
                {t('labs.report.originalCsv', 'Original cells')}
              </summary>
              <ol className="list-decimal pl-5">
                {csv.cells.map((c, i) => (
                  <li key={i} className="whitespace-pre-wrap">
                    {c || '—'}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!review &&
            (csv.issues.includes('columns') ||
              csv.issues.includes('quotes')) && (
              <label className="flex gap-2 items-center text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  checked={!!csv.checked}
                  onChange={(e) => patch({ checked: e.target.checked })}
                />
                {t(
                  'labs.report.columns',
                  'Unexpected column count or broken quotes. I checked this row against the original file.'
                )}
              </label>
            )}
          {!csv.changed && csv.match.kind === 'saved' && (
            <p>{t('labs.report.previous', 'Previously chosen')}</p>
          )}
          {!marker && csv.match.kind === 'ambiguous' && (
            <p>
              {t(
                'labs.report.ambiguous',
                'Several markers match. Choose the one on your report.'
              )}
            </p>
          )}
          {!review && !marker && candidates.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {candidates.map((target) => (
                <Button
                  key={target.kind === 'builtin' ? target.key : target.id}
                  className="h-auto whitespace-normal"
                  variant="secondary"
                  size="sm"
                  onClick={() => change?.(chooseCsvMarker(row, target))}
                >
                  {t('labs.report.useSuggested', 'Use {{name}}', {
                    name: target.name,
                  })}
                  <MarkerKind kind={target.kind} />
                </Button>
              ))}
            </div>
          )}
          {!marker && csv.match.kind === 'stale' && (
            <p>
              {t(
                'labs.report.staleMatch',
                'The previous match is unavailable. Choose a marker again.'
              )}
            </p>
          )}
          {marker && mismatch && (
            <p className="text-amber-800 dark:text-amber-300">
              {t(
                'labs.report.unitConflict',
                'This marker usually uses {{unit}}. Check the supplied unit. No conversion is applied.',
                { unit: expected }
              )}
            </p>
          )}
          {marker && canMap && (!review || csv.mapping) && (
            <div className="flex flex-col gap-1 text-xs">
              {(!review || csv.mapping === 'remember') && (
                <label className="flex items-center gap-2">
                  {!review && (
                    <input
                      type="checkbox"
                      checked={csv.mapping === 'remember'}
                      onChange={(e) =>
                        patch({
                          mapping: e.target.checked ? 'remember' : undefined,
                        })
                      }
                    />
                  )}
                  {t(
                    'labs.report.remember',
                    'Remember this match for future imports'
                  )}
                </label>
              )}
              {saved && (!review || csv.mapping === 'forget') && (
                <label className="flex items-center gap-2">
                  {!review && (
                    <input
                      type="checkbox"
                      checked={csv.mapping === 'forget'}
                      onChange={(e) =>
                        patch({
                          mapping: e.target.checked ? 'forget' : undefined,
                        })
                      }
                    />
                  )}
                  {t('labs.report.forget', 'Forget the previous match')}
                </label>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
