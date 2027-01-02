import { useMemo, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildLabMarkers,
  withLabMarkerNames,
  type LabMarkerLabels,
  LAB_CSV_HEADERS,
  parseLabCsv,
  type LabCsvSelection,
  canRememberLabName,
} from '@workspace/shared';
import { useLabCsvPreview } from '@/hooks/Labs/useLabResults';
import { useCsvFormat } from '@/hooks/useCsvFormat';
import CsvFormatBar from '@/components/CsvImport/CsvFormatBar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import LabCsvColumns from './LabCsvColumns';
import LabReportEditor from './LabReportEditor';
import { csvCollectionTime, csvDraft, type ReportRow } from './labReportDraft';

const sample =
  LAB_CSV_HEADERS.join(',') +
  '\r\nHDL Cholesterol,mg/dL,80 - 100,60 - 100,40 - 100,62\r\n';

export default function LabCsvDialog(
  props: Pick<
    ComponentProps<typeof LabReportEditor>,
    'owner' | 'markers' | 'labels' | 'sex' | 'onClose'
  > & { catalogLabels: LabMarkerLabels }
) {
  const { t } = useTranslation();
  const { options, setOptions, resetForNewInput } = useCsvFormat();
  const [text, setText] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<ReportRow[]>();
  const { lookup } = useLabCsvPreview(props.owner);
  const [selection, setSelection] = useState<LabCsvSelection>({});
  const [confirmed, setConfirmed] = useState(false);
  const [useTimestamp, setUseTimestamp] = useState(false);
  function select(next: LabCsvSelection) {
    setSelection(next);
    setConfirmed(false);
    setUseTimestamp(false);
    setError('');
  }
  const parsed = useMemo(
    () => (text === undefined ? null : parseLabCsv(text, options, selection)),
    [text, options, selection]
  );
  const timestamp = parsed ? csvCollectionTime(parsed) : undefined;
  const needsConfirmation =
    !!parsed && (parsed.layout.needsConfirmation || parsed.sections.length > 0);
  const blocked =
    busy ||
    !parsed?.rows ||
    parsed.needsDecimalChoice ||
    (needsConfirmation && !confirmed);
  async function read(file?: File) {
    resetForNewInput();
    select({});
    setText(undefined);
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setError(t('labs.report.size', 'Choose a file up to 1 MB.'));
      return;
    }
    setBusy(true);
    try {
      const raw = await file.text();
      if (raw.includes('\u0000') || raw.includes('\uFFFD')) throw new Error();
      setText(raw);
    } catch {
      setError(t('labs.report.read', 'Choose a UTF-8 CSV or TSV file.'));
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    if (blocked || !parsed?.rows) return;
    setBusy(true);
    setError('');
    const names = [
      ...new Set(parsed.rows.filter(canRememberLabName).map((row) => row.name)),
    ];
    try {
      const { saved, merged, displayNames, custom, latest } =
        await lookup(names);
      const labels = withLabMarkerNames(props.catalogLabels, displayNames);
      const markers = buildLabMarkers(custom, latest, labels, props.sex);
      setDraft(csvDraft(parsed.rows, markers, labels, saved, merged));
    } catch {
      setError(
        t(
          'labs.report.matchError',
          'Could not load saved measurement matches. Try again.'
        )
      );
    } finally {
      setBusy(false);
    }
  }
  if (draft)
    return (
      <LabReportEditor
        {...props}
        csvRows={draft}
        csvCollection={useTimestamp ? timestamp : undefined}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {t('labs.report.csv', 'Import lab results from CSV')}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          {t(
            'labs.report.csvHelp',
            'Import one report at a time, up to 200 measurements. Leave missing ranges blank or use a dash. Quote names that contain commas.'
          )}
        </p>
        <a
          className="text-primary underline text-sm"
          href={'data:text/csv;charset=utf-8,' + encodeURIComponent(sample)}
          download="lab-results.csv"
        >
          {t('labs.report.template', 'Download CSV template')}
        </a>
        <Input
          aria-label={t('labs.report.file', 'Lab CSV file')}
          disabled={busy}
          type="file"
          accept=".csv,.tsv,text/csv,text/tab-separated-values"
          onChange={(e) => void read(e.target.files?.[0])}
        />
        {parsed && (
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <CsvFormatBar
              capabilities={{
                quote: true,
                decimal: true,
                delimiter: true,
                date: false,
              }}
              detection={parsed.detection}
              value={options}
              onChange={(next) => {
                select(
                  next.delimiter !== options.delimiter ||
                    next.quoteChar !== options.quoteChar
                    ? {}
                    : selection
                );
                setOptions(next);
              }}
            />
            <LabCsvColumns
              preview={parsed}
              selection={selection}
              onChange={select}
            />
            {parsed.needsDecimalChoice && (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  'labs.report.decimalChoice',
                  'Choose a decimal format above. A value such as 1,234 could mean 1234 or 1.234. This choice also applies to range limits.'
                )}
              </p>
            )}
            {parsed.error ? (
              <p role="alert" className="text-sm text-destructive">
                {parsed.error === 'limit'
                  ? t('labs.report.limit', 'Use at most 200 measurements.')
                  : parsed.error === 'empty'
                    ? t('labs.report.emptyFile', 'No measurements found.')
                    : parsed.error === 'columns'
                      ? t(
                          'labs.report.tooWide',
                          'Use at most 56 source columns.'
                        )
                      : parsed.layout.headers.length < 6
                        ? t(
                            'labs.report.tooFew',
                            'Check the delimiter and header row. Six columns are required.'
                          )
                        : t(
                            'labs.report.uniqueColumns',
                            'Select six different columns, including one result column.'
                          )}
              </p>
            ) : (
              <p className="text-sm">
                {t(
                  'labs.report.found',
                  'Found {{total}} rows. {{issues}} have formatting errors. You can fix or skip them before saving.',
                  {
                    total: parsed.rows.length,
                    issues: parsed.rows.filter((r) => r.issues.length).length,
                  }
                )}
              </p>
            )}
            {parsed.rows && timestamp && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={useTimestamp}
                  onChange={(e) => setUseTimestamp(e.target.checked)}
                />
                {t(
                  'labs.report.collectionTimestamp',
                  'Use {{stamp}} as the local collection date and time',
                  { stamp: timestamp.label }
                )}
              </label>
            )}
            {parsed.rows && needsConfirmation && (
              <label className="flex items-start gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {t(
                  'labs.report.confirmColumns',
                  'I checked the header, selected columns and excluded rows.'
                )}
              </label>
            )}
          </fieldset>
        )}
        <p className="text-muted-foreground text-xs">
          {t(
            'labs.report.privacy',
            'The file stays in this browser. Sparky checks names for saved matches and checks your edited report for duplicates. Nothing is saved until you confirm.'
          )}
        </p>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button disabled={blocked} onClick={start}>
            {t('labs.report.continueCsv', 'Check measurements')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
