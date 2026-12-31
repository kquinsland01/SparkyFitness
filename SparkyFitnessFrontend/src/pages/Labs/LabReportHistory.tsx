import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  LabMarker,
  LabMarkerLabels,
  LabReportSummary,
  LabReportDetail,
  LabSex,
} from '@workspace/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import ConfirmationDialog from '@/components/ui/ConfirmationDialog';
import {
  REPORT_PAGE_SIZE,
  useLabReport,
  useDeleteLabReport,
} from '@/hooks/Labs/useLabResults';
import LabRangeBar, { ReportRangeNotice } from './LabRangeBar';
import { MarkerKind } from './LabMarkerSearch';
import LabReportEditor from './LabReportEditor';
import { usePreferences } from '@/contexts/PreferencesContext';
import { LabFastingBadge } from './LabFastingControl';
import { formatLabRange, labResultText, formatLabTime } from './labFormat';

const heading = (report: LabReportDetail['report'], timeFormat: string) =>
  [
    report.lab_name,
    report.collected_on,
    formatLabTime(report.collected_time, timeFormat),
  ]
    .filter(Boolean)
    .join(' · ');
type Catalog = { markers: LabMarker[]; labels: LabMarkerLabels };
function lookup(id: string, { markers, labels }: Catalog) {
  return labels[id] ?? markers.find((m) => m.markerId === id)?.name ?? id;
}

export function LabReportHistory({
  reports,
  offset,
  setOffset,
  onOpen,
  ...catalog
}: Catalog & {
  reports: LabReportSummary[];
  offset: number;
  setOffset: (n: number) => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { timeFormat } = usePreferences();
  return (
    <div className="space-y-2">
      {reports.length === 0 ? (
        <p className="p-6 text-center text-muted-foreground">
          {t('labs.report.empty', 'No reports on this page.')}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {reports.slice(0, REPORT_PAGE_SIZE).map((report) => (
            <li key={report.id}>
              <button
                type="button"
                onClick={() => onOpen(report.id)}
                className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-accent"
              >
                <div className="min-w-0">
                  <div className="font-medium break-words">
                    {heading(report, timeFormat) ||
                      t('labs.report.untitled', 'Lab report')}
                  </div>
                  <div className="text-sm break-words text-muted-foreground">
                    {report.marker_ids
                      .map((id) => lookup(id, catalog))
                      .join(', ')}
                    {report.result_count > 3 ? ' …' : ''}
                  </div>
                </div>
                <span className="text-sm">
                  {t('labs.report.count', 'Measurements: {{total}}', {
                    total: report.result_count,
                  })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(offset > 0 || reports.length > REPORT_PAGE_SIZE) && (
        <div className="flex justify-between">
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => setOffset(offset - REPORT_PAGE_SIZE)}
          >
            {t('common.previous', 'Previous')}
          </Button>
          <Button
            variant="outline"
            disabled={reports.length <= REPORT_PAGE_SIZE}
            onClick={() => setOffset(offset + REPORT_PAGE_SIZE)}
          >
            {t('common.next', 'Next')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function LabReportViewer({
  owner,
  writable,
  catalogState,
  retryCatalog,
  id,
  onClose,
  onMarker,
  sex,
  ...catalog
}: Catalog & {
  id: string;
  owner: string;
  writable: boolean;
  catalogState: 'loading' | 'error' | 'ready';
  retryCatalog: () => void;
  sex: LabSex | null;
  onClose: () => void;
  onMarker: (marker: string) => void;
}) {
  const { t } = useTranslation();
  const { timeFormat } = usePreferences();
  const [edit, setEdit] = useState<LabReportDetail | null>(null);
  const [deleting, setDeleting] = useState<LabReportDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const { data, isError } = useLabReport(id, owner, !deleting);
  const remove = useDeleteLabReport(owner);
  // Report detail can be newer than a successfully cached marker list.
  const missingMarker = data?.results.some(
    (row) =>
      row.custom_marker_id &&
      !catalog.markers.some(
        (marker) => marker.markerId === row.custom_marker_id
      )
  );
  const catalogReady = catalogState === 'ready' && !missingMarker;
  if (edit)
    return (
      <LabReportEditor
        owner={owner}
        {...catalog}
        sex={sex}
        report={edit}
        onClose={onClose}
      />
    );
  if (deleting)
    return (
      <ConfirmationDialog
        open
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null);
        }}
        title={t('labs.report.delete', 'Delete report')}
        variant="destructive"
        description={t(
          'labs.report.deletePrompt',
          'Delete {{name}} and all {{total}} measurements? This cannot be undone.',
          {
            name: heading(deleting.report, timeFormat),
            total: deleting.results.length,
          }
        )}
        confirmDisabled={remove.isPending}
        onConfirm={() =>
          remove.mutate(
            { id, revision: deleting.report.revision },
            {
              onSuccess: onClose,
              onError: () => {
                setDeleting(null);
                setFailed(true);
              },
            }
          )
        }
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle className="break-words">
            {(data && heading(data.report, timeFormat)) ||
              t('labs.report.untitled', 'Lab report')}
          </DialogTitle>
        </DialogHeader>
        {failed || isError ? (
          <p role="alert">
            {t(
              'labs.report.reopen',
              'Could not load or change this report. Close and reopen it to try again.'
            )}
          </p>
        ) : data ? (
          <>
            {data.results.some((r) => r.ranges) && <ReportRangeNotice />}
            <ul className="divide-y">
              {data.results.map((row) => {
                const key = row.marker_key ?? row.custom_marker_id ?? '';
                const range = formatLabRange(
                  row.ref_range_low,
                  row.ref_range_high,
                  row.unit
                );
                return (
                  <li
                    key={row.id}
                    className="space-y-1 py-3 text-sm break-words"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <button
                        className="text-left font-medium underline underline-offset-4"
                        onClick={() =>
                          onMarker(
                            (row.marker_key ? 'builtin:' : 'custom:') + key
                          )
                        }
                      >
                        {lookup(key, catalog)}
                        <MarkerKind
                          kind={row.marker_key ? 'builtin' : 'custom'}
                        />
                      </button>
                      <strong>{labResultText(row)}</strong>
                      <LabFastingBadge fasting={row.fasting} />
                    </div>
                    {(row.lab_name !== data.report.lab_name ||
                      row.entry_date !== data.report.collected_on) && (
                      <p>
                        {[row.lab_name, row.entry_date]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <LabRangeBar
                      qualified={!!row.value_text}
                      value={row.value_numeric}
                      ranges={row.ranges}
                      markerKey={row.marker_key}
                      unit={row.unit}
                    />
                    {range && (
                      <p className="text-muted-foreground">
                        {t(
                          'labs.referenceRange',
                          'Reference range: {{range}}',
                          { range }
                        )}
                      </p>
                    )}
                    {row.notes && <p>{row.notes}</p>}
                  </li>
                );
              })}
            </ul>
            {writable && !catalogReady && catalogState !== 'loading' && (
              <div role="alert">
                {t('labs.loadFailed', 'Could not load your lab results.')}
                <Button variant="link" onClick={retryCatalog}>
                  {t('common.retry', 'Retry')}
                </Button>
              </div>
            )}
            {writable && (
              <DialogFooter>
                <Button variant="outline" onClick={() => setDeleting(data)}>
                  {t('labs.report.delete', 'Delete report')}
                </Button>
                <Button disabled={!catalogReady} onClick={() => setEdit(data)}>
                  {t('labs.report.edit', 'Edit report')}
                </Button>
              </DialogFooter>
            )}
          </>
        ) : (
          <p>{t('common.loading', 'Loading...')}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
