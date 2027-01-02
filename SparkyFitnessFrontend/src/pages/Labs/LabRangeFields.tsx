import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LAB_TIERS, sameLabRangeUnit } from '@workspace/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTierLabels } from './useTierLabels';
import { rangeLabels, type ReportRow } from './labReportDraft';

export default function LabRangeFields({
  row,
  change,
}: {
  row: ReportRow;
  change: (patch: Partial<ReportRow>) => void;
}) {
  const { t } = useTranslation();
  const labels = useTierLabels();
  const markerKey = row.marker?.kind === 'builtin' ? row.marker.key : null;
  const original = row.saved?.original_ranges;
  const present = LAB_TIERS.some(
    (key) => !['', '-', '−'].includes(row.bands[key].trim())
  );
  const [expanded, setExpanded] = useState(!!(present || original));
  if (row.text && !present) return null;
  const missingUnit = !row.unit.trim();
  const incompatible =
    present &&
    (row.text ||
      (row.bandsUnit !== '' &&
        !sameLabRangeUnit(row.unit, row.bandsUnit, markerKey)));
  return (
    <details
      open={expanded || incompatible}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
      className="space-y-2 text-sm"
    >
      <summary className="cursor-pointer text-muted-foreground">
        {t('labs.report.bands', 'Report ranges (optional)')}
      </summary>
      {incompatible ? (
        <p role="alert">
          {t(
            'labs.report.incompatible',
            'Clear these ranges before changing the unit or switching to a text result.'
          )}
        </p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {missingUnit
              ? t(
                  'labs.report.rangeUnit',
                  'Enter the unit shown on the report before adding ranges.'
                )
              : t(
                  'labs.report.rangeHint',
                  'Enter only ranges on the report, such as 40–70 or < 90. Leave missing ranges blank.'
                )}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {LAB_TIERS.map((tier) => (
              <Label key={tier} className="grid gap-2">
                {labels[tier]}
                <Input
                  value={row.bands[tier]}
                  disabled={missingUnit}
                  maxLength={120}
                  onChange={(event) =>
                    change({
                      bandsUnit: row.unit,
                      bands: { ...row.bands, [tier]: event.target.value },
                    })
                  }
                />
              </Label>
            ))}
          </div>
        </>
      )}
      {present && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            change({ bands: rangeLabels(null), bandsUnit: row.unit })
          }
        >
          {t('labs.report.clear', 'Clear ranges')}
        </Button>
      )}
      {original && !row.text && (
        <Button
          size="sm"
          variant="outline"
          disabled={!sameLabRangeUnit(row.unit, original.unit, markerKey)}
          onClick={() =>
            change({ bands: rangeLabels(original), bandsUnit: original.unit })
          }
        >
          {t('labs.report.restore', 'Restore original ranges')}
        </Button>
      )}
    </details>
  );
}
