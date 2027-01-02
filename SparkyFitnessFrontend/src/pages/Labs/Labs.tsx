import LabCsvDialog from './LabCsvDialog';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  ChevronDown,
  FileUp,
  FileSpreadsheet,
  Merge,
  MoreVertical,
  Pencil,
  FileText,
  Plus,
  Trash2,
  Type,
} from 'lucide-react';
import {
  LAB_MARKER_PRESETS,
  buildLabMarkers,
  labMarkerHistory,
  labMarkerQueryFromId,
  labMergeDestinations,
  labResultStatus,
  labSexFromGender,
  withLabMarkerNames,
  type LabFastingFilter,
  type LabMarker,
  type LabMarkerLabels,
  type LabResultResponse,
} from '@workspace/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ConfirmationDialog from '@/components/ui/ConfirmationDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useActiveUser } from '@/contexts/ActiveUserContext';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';
import { useProfileQuery } from '@/hooks/Settings/useProfile';
import {
  LAB_HISTORY_LIMIT,
  useDeleteLabImports,
  useDeleteLabMarker,
  useDeleteLabResult,
  useLabHistory,
  useLabReports,
  useLabMarkerNames,
  useLabMarkers,
  useLatestLabResults,
} from '@/hooks/Labs/useLabResults';
import LabImportDialog from './LabImportDialog';
import ClinicalRecordImportDialog from '@/pages/Settings/ClinicalRecordImportDialog';
import { invalidateClinicalRecords } from '@/hooks/ClinicalRecords/useClinicalRecords';
import LabMarkerChart from './LabMarkerChart';
import { LabReportHistory, LabReportViewer } from './LabReportHistory';
import LabRangeBar, { ReportRangeNotice } from './LabRangeBar';
import LabReportEditor from './LabReportEditor';
import LabResultDialog from './LabResultDialog';
import { usePreferences } from '@/contexts/PreferencesContext';
import { formatLabRange, labResultText, formatLabTime } from './labFormat';
import LabMarkerMergeDialog from './LabMarkerMergeDialog';
import LabMarkerRenameDialog from './LabMarkerRenameDialog';
import LabResultMoveDialog from './LabResultMoveDialog';
import LabResultsByDate from './LabResultsByDate';
import { LabFastingBadge } from './LabFastingControl';

const statusVariant = (status: string) =>
  status === 'in_range' ? 'secondary' : 'destructive';

const Labs = () => {
  const { activeUserId, hasWritePermission } = useActiveUser();
  const writable = hasWritePermission('checkin');
  return activeUserId ? (
    <ProfileLabs
      key={activeUserId + String(writable)}
      owner={activeUserId}
      writable={writable}
    />
  ) : null;
};
const ProfileLabs = ({
  owner,
  writable,
}: {
  owner: string;
  writable: boolean;
}) => {
  const { t } = useTranslation();
  const { timeFormat } = usePreferences();
  const queryClient = useQueryClient();

  const profile = useProfileQuery(owner, { pinOwner: true });
  const sex = labSexFromGender(profile.data?.gender);

  const customMarkers = useLabMarkers(owner);
  const latest = useLatestLabResults(owner);

  // Built-in markers are named from the catalog, or by the user's own name
  // for them.
  const catalogLabels: LabMarkerLabels = useMemo(
    () =>
      Object.fromEntries(
        LAB_MARKER_PRESETS.map((p) => [
          p.key,
          t(`labs.markers.${p.key}`, p.displayName),
        ])
      ),
    [t]
  );
  const markerNames = useLabMarkerNames(owner);
  const labels: LabMarkerLabels = useMemo(
    () => withLabMarkerNames(catalogLabels, markerNames.data ?? []),
    [catalogLabels, markerNames.data]
  );

  const markers = useMemo(
    () =>
      buildLabMarkers(customMarkers.data ?? [], latest.data ?? [], labels, sex),
    [customMarkers.data, latest.data, labels, sex]
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = markers.find((m) => m.id === selectedId) ?? null;

  const [offset, setOffset] = useState(0);

  const [reportId, setReportId] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const reports = useLabReports(offset, owner);
  const [addOpen, setAddOpen] = useState(false);
  const addResult = () =>
    reports.data ? setGroupOpen(true) : setAddOpen(true);
  const [csvOpen, setCsvOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [clinicalImportOpen, setClinicalImportOpen] = useState(false);
  const [editing, setEditing] = useState<LabResultResponse | null>(null);
  const [deleteResult, setDeleteResult] = useState<LabResultResponse | null>(
    null
  );
  const [deleteMarker, setDeleteMarker] = useState(false);
  const [deleteImports, setDeleteImports] = useState(false);
  const [view, setView] = useState<'marker' | 'date' | 'report'>('marker');
  const showReports = view === 'report';
  const [renameOpen, setRenameOpen] = useState(false);
  const [moving, setMoving] = useState<LabResultResponse | null>(null);
  const [merge, setMerge] = useState<{ source: LabMarker | null } | null>(null);
  const [fastingFilter, setFastingFilter] = useState<LabFastingFilter>('all');

  const history = useLabHistory(
    selected ? labMarkerQueryFromId(selected.id) : null,
    selected?.id ?? '',
    owner
  );
  const deleteResultMutation = useDeleteLabResult(owner);
  const deleteMarkerMutation = useDeleteLabMarker(owner);
  const deleteImportsMutation = useDeleteLabImports(owner);

  const allResults = history.data ?? [];
  const {
    results,
    hasFasting,
    points,
    notPlotted,
    lastPlotted,
    range,
    fallback,
    unitless,
  } = labMarkerHistory(allResults, selected, fastingFilter, {
    exactOnly: true,
  });
  const chartUnit = lastPlotted?.unit ?? '';
  const referenceSource = (marker: LabMarker, result?: LabResultResponse) => {
    if (result?.ref_range_low != null || result?.ref_range_high != null)
      return null;
    return marker.markerKey
      ? t('labs.report.preset', 'Sparky preset')
      : t('labs.report.customDefault', 'Custom marker default');
  };
  const chartSource = selected && referenceSource(selected, lastPlotted);

  const statusLabel = (result: LabResultResponse, marker: LabMarker) => {
    if (result.value_text) return null;
    const status = labResultStatus(
      result,
      marker === selected ? fallback : marker
    );
    if (status === 'unknown') return null;
    const source = referenceSource(marker, result);
    const text =
      status === 'low'
        ? t('labs.status.low', 'Low')
        : status === 'high'
          ? t('labs.status.high', 'High')
          : t('labs.status.inRange', 'In range');
    return (
      <Badge
        className="min-w-0 max-w-full flex-wrap whitespace-normal break-words"
        variant={statusVariant(status)}
      >
        <span>{text}</span>
        {source && <span className="ml-1">· {source}</span>}
      </Badge>
    );
  };

  const editAction = (result: LabResultResponse) => {
    const linked = reports.data && result.report_id;
    const imported = (result.report_origin ?? result.source) !== 'manual';
    // Linked imports can carry per-result corrections alongside the header.
    const allowEdit =
      writable &&
      (!result.report_id ||
        (reports.data === null && !reports.isError) ||
        (linked && imported));
    return (
      <>
        {linked && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('labs.report.open', 'Open report')}
            onClick={() => setReportId(linked)}
          >
            <FileText className="size-4" />
          </Button>
        )}
        {allowEdit && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('common.edit', 'Edit')}
            onClick={() => setEditing(result)}
          >
            <Pencil className="size-4" />
          </Button>
        )}
      </>
    );
  };
  const loading = customMarkers.isPending || latest.isPending;
  // Built from empty data, a failed load would look like no results at all.
  const loadFailed = customMarkers.isError || latest.isError;

  return (
    <div className="container mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">
          {t('nav.labs', 'Lab results')}
        </h1>
        {writable && (
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="flex items-center gap-1.5">
                  <FileUp className="h-4 w-4" />
                  <span>{t('labs.import.dataCta', 'Import data')}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onSelect={() => setImportOpen(true)}
                  className="cursor-pointer"
                >
                  <FileUp className="mr-2 h-4 w-4" />
                  <span>
                    {t('labs.import.fromReport', 'From a report (PDF / image)')}
                  </span>
                </DropdownMenuItem>
                {reports.data && (
                  <DropdownMenuItem
                    disabled={
                      !customMarkers.isSuccess ||
                      !latest.isSuccess ||
                      customMarkers.isFetching
                    }
                    onSelect={() => setCsvOpen(true)}
                    className="cursor-pointer"
                  >
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                    {t('labs.report.fromCsv', 'From CSV')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() => setClinicalImportOpen(true)}
                  className="cursor-pointer"
                >
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  <span>
                    {t('labs.import.clinicalRecord', 'From C-CDA (XML / zip)')}
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {reports.isPending || reports.isError || loading || loadFailed ? (
              <Skeleton className="h-10 w-32" />
            ) : (
              <Button onClick={addResult}>
                <Plus className="mr-2 h-4 w-4" />
                {t('labs.add', 'Add lab result')}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('labs.moreActions', 'More actions')}
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => setMerge({ source: selected })}
                >
                  <Merge className="mr-2 h-4 w-4" />
                  {t('labs.merge.menu', 'Merge markers…')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDeleteImports(true)}>
                  {t('labs.import.deleteTitle', 'Delete imported results')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
      {reports.isError && (
        <Button variant="outline" onClick={() => reports.refetch()}>
          {t('labs.report.retry', 'Could not load reports. Retry')}
        </Button>
      )}

      <Tabs value={view} onValueChange={(next) => setView(next as typeof view)}>
        <TabsList>
          <TabsTrigger value="marker">
            {t('labs.view.byMarker', 'By marker')}
          </TabsTrigger>
          <TabsTrigger value="date">
            {t('labs.view.byDate', 'By date')}
          </TabsTrigger>
          {(reports.data || showReports) && (
            <TabsTrigger value="report">
              {t('labs.report.byReport', 'By report')}
            </TabsTrigger>
          )}
        </TabsList>
      </Tabs>
      {showReports ? (
        reports.data ? (
          <LabReportHistory
            reports={reports.data}
            offset={offset}
            setOffset={setOffset}
            markers={markers}
            labels={labels}
            onOpen={setReportId}
          />
        ) : reports.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <Button onClick={() => reports.refetch()}>
            {t('common.retry', 'Retry')}
          </Button>
        )
      ) : loading ? (
        <Skeleton className="h-48 w-full" />
      ) : loadFailed ? (
        <Card>
          <CardContent
            role="alert"
            className="py-10 text-center text-destructive"
          >
            {t('labs.loadFailed', 'Could not load your lab results.')}
          </CardContent>
        </Card>
      ) : markers.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            {t(
              'labs.empty',
              'No lab results yet. Add a result like HbA1c, LDL or vitamin D and track it over time.'
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {view === 'date' ? (
            <LabResultsByDate
              markers={markers}
              labels={labels}
              statusLabel={statusLabel}
              owner={owner}
              editAction={editAction}
              onOpenMarker={(id) => {
                setSelectedId(id);
                setFastingFilter('all');
                setView('marker');
              }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <Card>
                <CardContent className="p-0">
                  <ul
                    className="divide-y"
                    aria-label={t('nav.labs', 'Lab results')}
                  >
                    {markers.map((marker) => (
                      <li key={marker.id}>
                        <button
                          type="button"
                          aria-pressed={marker.id === selectedId}
                          onClick={() => {
                            setSelectedId(marker.id);
                            setFastingFilter('all');
                          }}
                          className={`flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-accent ${
                            marker.id === selectedId ? 'bg-accent' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {marker.name}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {marker.latest
                                ? [
                                    marker.latest.entry_date,
                                    formatLabTime(
                                      marker.latest.collected_time,
                                      timeFormat
                                    ),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')
                                : t('labs.noResults', 'No results')}
                            </div>
                          </div>
                          {marker.latest && (
                            <div className="flex min-w-0 max-w-[60%] flex-wrap items-center justify-end gap-2">
                              <span className="min-w-0 break-words text-sm">
                                {labResultText(marker.latest)}
                              </span>
                              {statusLabel(marker.latest, marker)}
                            </div>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              {selected && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-lg">{selected.name}</CardTitle>
                    {writable && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={reports.isPending || reports.isError}
                          onClick={addResult}
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          {t('labs.add', 'Add lab result')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('labs.rename.title', 'Rename marker')}
                          onClick={() => setRenameOpen(true)}
                        >
                          <Type className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t(
                            'labs.merge.withThis',
                            'Merge this marker into another'
                          )}
                          onClick={() => setMerge({ source: selected })}
                        >
                          <Merge className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t(
                            'labs.deleteMarker',
                            'Delete marker and all results'
                          )}
                          onClick={() => setDeleteMarker(true)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {formatLabRange(range.low, range.high, chartUnit) && (
                      <div className="text-sm text-muted-foreground">
                        {chartSource && (
                          <Badge className="mr-2" variant="outline">
                            {chartSource}
                          </Badge>
                        )}
                        {t(
                          'labs.referenceRange',
                          'Reference range: {{range}}',
                          {
                            range: formatLabRange(
                              range.low,
                              range.high,
                              chartUnit
                            ),
                          }
                        )}
                      </div>
                    )}
                    {hasFasting && (
                      <div
                        role="group"
                        aria-label={t('labs.fasting.filter', 'Show results')}
                        className="flex flex-wrap gap-2"
                      >
                        {(
                          [
                            ['all', t('labs.fasting.all', 'All')],
                            ['fasting', t('labs.fasting.yes', 'Fasting')],
                            [
                              'not_fasting',
                              t('labs.fasting.no', 'Not fasting'),
                            ],
                          ] as const
                        ).map(([value, label]) => (
                          <Button
                            key={value}
                            size="sm"
                            variant={
                              fastingFilter === value ? 'default' : 'outline'
                            }
                            aria-pressed={fastingFilter === value}
                            onClick={() => setFastingFilter(value)}
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    )}
                    {history.isLoading ? (
                      <Skeleton className="h-64 w-full" />
                    ) : history.isError ? (
                      <p role="alert" className="text-sm text-destructive">
                        {t(
                          'labs.loadFailed',
                          'Could not load your lab results.'
                        )}
                      </p>
                    ) : !points.length && results.length ? null : (
                      <LabMarkerChart
                        points={points}
                        unit={chartUnit}
                        low={range.low}
                        high={range.high}
                      />
                    )}
                    {!history.isError && (
                      <>
                        {notPlotted > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {t('labs.chartOtherUnits', {
                              count: notPlotted,
                              defaultValue_one:
                                '{{count}} result with a missing or different unit is not plotted.',
                              defaultValue_other:
                                '{{count}} results with missing or different units are not plotted.',
                            })}
                          </p>
                        )}
                        <ul className="divide-y rounded-md border">
                          {[...results]
                            .sort((a, b) =>
                              b.entry_date.localeCompare(a.entry_date)
                            )
                            .map((result) => (
                              <li
                                key={result.id}
                                className="flex flex-wrap items-center justify-between gap-2 p-3"
                              >
                                <div>
                                  <div className="text-sm font-medium">
                                    {labResultText(result)}
                                    {result.value_numeric !== null &&
                                      !unitless &&
                                      !result.unit.trim() && (
                                        <span className="ml-2 text-xs text-muted-foreground">
                                          {t(
                                            'labs.unknownUnit',
                                            'Unit missing'
                                          )}
                                        </span>
                                      )}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {[
                                      result.entry_date,
                                      formatLabTime(
                                        result.collected_time,
                                        timeFormat
                                      ),
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                    {result.lab_name
                                      ? ` · ${result.lab_name}`
                                      : ''}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                  <LabFastingBadge fasting={result.fasting} />
                                  {statusLabel(result, selected)}
                                  {editAction(result)}
                                  {writable && (
                                    <>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label={t(
                                          'labs.move.title',
                                          'Move result'
                                        )}
                                        onClick={() => setMoving(result)}
                                      >
                                        <ArrowRightLeft className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label={t(
                                          'labs.deleteTitle',
                                          'Delete result'
                                        )}
                                        onClick={() => setDeleteResult(result)}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                                {result.ranges && (
                                  <div className="w-full">
                                    <LabRangeBar
                                      qualified={!!result.value_text}
                                      value={result.value_numeric}
                                      markerKey={result.marker_key}
                                      unit={result.unit}
                                      ranges={result.ranges}
                                    />
                                  </div>
                                )}
                              </li>
                            ))}
                        </ul>
                        {results.some((r) => r.ranges) && <ReportRangeNotice />}
                        {allResults.length >= LAB_HISTORY_LIMIT && (
                          <p className="text-xs text-muted-foreground">
                            {t(
                              'labs.historyCutOff',
                              'History shows at most the newest {{count}} results.',
                              { count: LAB_HISTORY_LIMIT }
                            )}
                          </p>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </>
      )}

      {groupOpen && (
        <LabReportEditor
          owner={owner}
          markers={markers}
          labels={labels}
          sex={sex}
          initial={view === 'marker' ? selected : null}
          onClose={() => {
            setGroupOpen(false);
            setOffset(0);
          }}
        />
      )}
      {reportId && (
        <LabReportViewer
          owner={owner}
          writable={writable}
          catalogState={loadFailed ? 'error' : loading ? 'loading' : 'ready'}
          retryCatalog={() => {
            void customMarkers.refetch();
            void latest.refetch();
          }}
          key={reportId}
          id={reportId}
          markers={markers}
          labels={labels}
          sex={sex}
          onClose={() => setReportId(null)}
          onMarker={(id) => {
            setSelectedId(id);
            setView('marker');
            setFastingFilter('all');
            setReportId(null);
          }}
        />
      )}
      {(addOpen || editing) && (
        <LabResultDialog
          owner={owner}
          key={editing?.id ?? selected?.id ?? 'new'}
          open
          onOpenChange={(open) => {
            if (!open) {
              setAddOpen(false);
              setEditing(null);
            }
          }}
          markers={markers}
          labels={labels}
          sex={sex}
          marker={addOpen ? selected : null}
          result={editing}
        />
      )}

      {csvOpen && (
        <LabCsvDialog
          catalogLabels={catalogLabels}
          owner={owner}
          markers={markers}
          labels={labels}
          sex={sex}
          onClose={() => setCsvOpen(false)}
        />
      )}
      {moving && (
        <LabResultMoveDialog
          owner={owner}
          result={moving}
          markers={markers}
          labels={labels}
          onOpenChange={(open) => !open && setMoving(null)}
        />
      )}

      {renameOpen && selected && (
        <LabMarkerRenameDialog
          owner={owner}
          marker={selected}
          catalogName={
            selected.markerKey &&
            catalogLabels[selected.markerKey] !== selected.name
              ? catalogLabels[selected.markerKey]
              : undefined
          }
          onOpenChange={setRenameOpen}
          onMergeInstead={() => {
            setRenameOpen(false);
            setMerge({ source: selected });
          }}
        />
      )}

      {merge && (
        <LabMarkerMergeDialog
          owner={owner}
          markers={labMergeDestinations(markers, labels, sex)}
          initialSource={merge.source}
          onOpenChange={(open) => !open && setMerge(null)}
          onMerged={(targetId) => {
            setSelectedId(targetId);
            setFastingFilter('all');
          }}
        />
      )}

      {importOpen && (
        <LabImportDialog
          owner={owner}
          open
          onOpenChange={setImportOpen}
          markers={markers}
          labels={labels}
          sex={sex}
        />
      )}

      {clinicalImportOpen && (
        <ClinicalRecordImportDialog
          owner={owner}
          open
          onOpenChange={setClinicalImportOpen}
          onImportComplete={() => {
            // Refreshes the labs and check-in measurement queries
            invalidateClinicalRecords(queryClient);
          }}
        />
      )}

      <ConfirmationDialog
        open={deleteResult !== null}
        onOpenChange={(open) => !open && setDeleteResult(null)}
        title={t('labs.deleteTitle', 'Delete result')}
        description={t('labs.deleteMessage', 'Delete this lab result?')}
        variant="destructive"
        confirmLabel={t('common.delete', 'Delete')}
        onConfirm={() => {
          if (deleteResult) deleteResultMutation.mutate(deleteResult.id);
          setDeleteResult(null);
        }}
      />
      <ConfirmationDialog
        open={deleteMarker}
        onOpenChange={setDeleteMarker}
        title={t('labs.deleteMarkerTitle', 'Delete marker')}
        description={t(
          'labs.deleteMarkerMessage',
          'Delete {{name}} and all of its results? This cannot be undone.',
          { name: selected?.name ?? '' }
        )}
        variant="destructive"
        confirmLabel={t('common.delete', 'Delete')}
        onConfirm={() => {
          if (selected) {
            deleteMarkerMutation.mutate(
              selected.markerKey
                ? { markerKey: selected.markerKey }
                : { markerId: selected.markerId as string },
              { onSuccess: () => setSelectedId(null) }
            );
          }
          setDeleteMarker(false);
        }}
      />
      <ConfirmationDialog
        open={deleteImports}
        onOpenChange={setDeleteImports}
        title={t('labs.import.deleteTitle', 'Delete imported results')}
        description={t(
          'labs.import.deleteReportsMessage',
          'Delete all imported reports, including CSV and PDF or image imports, and any results added to them later? Custom markers left empty by this action and their saved matches will also be deleted. Manual reports and standalone results are kept.'
        )}
        variant="destructive"
        confirmLabel={t('common.delete', 'Delete')}
        onConfirm={() => {
          deleteImportsMutation.mutate(undefined, {
            onSuccess: (deleted) => {
              toast({
                title: t('labs.import.deleted', {
                  count: deleted.results,
                  defaultValue_one: 'Deleted {{count}} imported result',
                  defaultValue_other: 'Deleted {{count}} imported results',
                }),
              });
              setSelectedId(null);
            },
          });
          setDeleteImports(false);
        }}
      />
    </div>
  );
};

export default Labs;
