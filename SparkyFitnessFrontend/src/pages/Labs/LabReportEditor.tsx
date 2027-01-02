import { LabUnitNotice } from './LabUnitNotice';
import { LabFastingControl, LabFastingBadge } from './LabFastingControl';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import {
  labComparisonUnit,
  canRememberLabName,
  createLabCsvReportBodySchema,
  updateLabReportBodySchema,
  isDayString,
  todayInZone,
  type LabMarker,
  type LabMarkerLabels,
  type LabReportDetail,
  type LabSex,
} from '@workspace/shared';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  useSaveLabReport,
  labReportError,
  useLabCsvPreview,
  type LabReportSubmission as Submission,
} from '@/hooks/Labs/useLabResults';
import { generateClientId } from '@/utils/generateClientId';
import {
  copyReference,
  previousReference,
  chooseReportMarker,
  reviewedMarker,
  defaultUnit,
  conflictingMappings,
  chooseCsvMarker,
  markerIdentity,
  newRow,
  prepareRow,
  reportBounds,
  savedRow,
  type ReportRow,
} from './labReportDraft';
import LabCsvSource from './LabCsvSource';
import LabMarkerSearch, { MarkerKind } from './LabMarkerSearch';
import LabRangeBar, { ReportRangeNotice } from './LabRangeBar';
import LabRangeFields from './LabRangeFields';
import { TimeInput } from '@/components/ui/TimeInput';
import { formatLabRange, formatLabTime, labResultText } from './labFormat';

type Props = {
  owner: string;
  markers: LabMarker[];
  labels: LabMarkerLabels;
  sex: LabSex | null;
  csvRows?: ReportRow[];
  csvCollection?: { date: string; time: string };
  initial?: LabMarker | null;
  report?: LabReportDetail;
  onClose: () => void;
};

export default function LabReportEditor({
  owner,
  markers,
  labels,
  sex,
  initial,
  csvRows,
  csvCollection,
  report,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const { timezone, timeFormat } = usePreferences();
  const save = useSaveLabReport(owner);
  const { check } = useLabCsvPreview(owner);
  const [possibleRepeat, setPossibleRepeat] = useState(false);
  // Only show the CSV default-unit hint when no saved result can give
  // the more specific previous-unit warning.
  const expected = ({ marker, csv }: ReportRow) => {
    if (!csv || !marker) return '';
    const id = markerIdentity(marker, markers);
    const existing = markers.find((m) => m.id === id);
    if (labComparisonUnit(existing?.latest)) return '';
    return existing?.ref_range_unit ?? defaultUnit(marker, markers, sex);
  };
  // A refetch must never silently advance an open draft to a newer revision.
  const [original] = useState(report?.report);
  const [date, setDate] = useState(
    original?.collected_on ??
      csvCollection?.date ??
      (original ? '' : todayInZone(timezone))
  );
  const [time, setTime] = useState(
    original?.collected_time ?? csvCollection?.time ?? ''
  );
  const [lab, setLab] = useState(original?.lab_name ?? '');
  const [rows, setRows] = useState<ReportRow[]>(() =>
    report
      ? report.results.map((r) => savedRow(r, markers, labels))
      : (csvRows ?? [newRow(initial)])
  );
  const [submitted, setSubmitted] = useState<Submission | null>(null);
  const [confirmedRows, setConfirmedRows] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const pending = useRef(false);
  const removed =
    report?.results.filter(
      (saved) => !rows.some((row) => row.saved?.id === saved.id)
    ) ?? [];
  const changedDay = !!original && date !== (original.collected_on ?? '');
  // An import may have an unknown day or one ahead of the current timezone.
  // Only a new date or a new measurement needs a day we can use today.
  const preserveDay =
    !!original && !changedDay && rows.every((row) => row.saved);
  const today = todayInZone(timezone);
  const changedLab = !!original && lab.trim() !== (original.lab_name ?? '');
  const included = rows.filter((row) => !row.skipped);
  const skipped = rows.filter((row) => row.skipped);
  const identities = included.map((r) =>
    r.marker ? markerIdentity(r.marker, markers) : null
  );
  const duplicates = new Set(
    identities.filter((id, i) => id && identities.indexOf(id) !== i)
  );
  // A catalog refresh can resolve a new name to an existing custom ID.
  // Confirmation only covers the rows and identities the user reviewed.
  const repeatedRows = JSON.stringify(
    identities.map((id) => (duplicates.has(id) ? id : null))
  );
  const confirmed = confirmedRows === repeatedRows;
  const reviewRows = rows.map((row) =>
    row.marker ? { ...row, marker: reviewedMarker(row.marker, markers) } : row
  );
  const prepared = reviewRows.map(prepareRow);
  const patch = (i: number, change: Partial<ReportRow>) => {
    setRows((prev) =>
      prev.map((r, index) => (index === i ? { ...r, ...change } : r))
    );
    setError('');
  };
  const review = async () => {
    if (pending.current) return;
    setPossibleRepeat(false);
    setError('');
    setAttempted(true);
    if (!preserveDay && (!isDayString(date) || date > todayInZone(timezone))) {
      setError(
        t(
          'labs.report.invalidDate',
          'Enter a valid collection date no later than today.'
        )
      );
      return;
    }
    if (!included.length) {
      setError(t('labs.report.include', 'Include at least one measurement.'));
      return;
    }
    if (conflictingMappings(included)) {
      setError(
        t(
          'labs.report.mappingConflict',
          'Choose one saved match per CSV name, or clear the conflicting choices.'
        )
      );
      return;
    }
    const first = rows.find((r, i) => !r.skipped && prepared[i]?.error);
    if (first) {
      document.getElementById('measurement-' + first.key)?.focus();
      setError(
        t('labs.report.fix', 'Correct or remove the highlighted measurements.')
      );
      return;
    }
    const payload = {
      entry_date: preserveDay ? undefined : date,
      collected_time: time || null,
      lab_name: original && !changedLab ? undefined : lab.trim() || null,
      results: prepared.flatMap((r, i) => (rows[i]?.skipped ? [] : [r.result])),
    };
    const invalid = t(
      'labs.report.invalid',
      'Check the measurements, units and collection details.'
    );
    if (original) {
      const parsed = updateLabReportBodySchema.safeParse({
        ...payload,
        revision: original.revision,
      });
      if (!parsed.success) {
        setError(invalid);
        return;
      }
      setSubmitted({ id: original.id, body: parsed.data });
    } else {
      const parsed = createLabCsvReportBodySchema.safeParse({
        ...payload,
        client_request_id: generateClientId(),
      });
      if (!parsed.success) {
        setError(invalid);
        return;
      }
      pending.current = true;
      try {
        const preview = {
          ...parsed.data,
          results: parsed.data.results.map(
            ({ mapping: _mapping, ...result }) => result
          ),
        };
        const { duplicate } = await check.mutateAsync(preview);
        setPossibleRepeat(duplicate);
        setSubmitted(
          csvRows ? { csv: true, body: parsed.data } : { body: preview }
        );
      } catch (cause) {
        // Servers with grouped entry but no CSV support predate this check.
        if (!csvRows && labReportError(cause)?.status === 404) {
          setSubmitted({ body: parsed.data });
          setPossibleRepeat(false);
          setRows(reviewRows);
          setConfirmedRows(null);
          return;
        }
        setError(
          t(
            'labs.report.checkFailed',
            'Could not check for matching reports. Retry review.'
          )
        );
      } finally {
        pending.current = false;
      }
    }
    setRows(reviewRows);
    setConfirmedRows(null);
  };
  const submit = async () => {
    if (
      !submitted ||
      pending.current ||
      stale ||
      (duplicates.size && !confirmed)
    )
      return;
    pending.current = true;
    setError('');
    try {
      await save.mutateAsync(submitted);
      onClose();
    } catch (cause) {
      const failure = labReportError(cause);
      const status = failure?.status;
      // Older report servers return an untyped 409 for a reserved name.
      // A rejected first POST has no saved revision to reopen.
      if (status === 409 && !submitted.id && !uncertain) {
        setSubmitted(null);
        setError(
          t(
            'labs.report.createConflict',
            'This report could not be created. Check for a marker name already in use and review the report again.'
          )
        );
        return;
      }
      if (status === 409 && !submitted.id) {
        setStale(true);
        setError(
          t(
            'labs.report.checkHistory',
            'The previous save could not be verified. Close and check your report history before trying again.'
          )
        );
        return;
      }
      // Marker checks run after replay and revision checks. A typed
      // rejection means the write rolled back, even on a retry.
      const data = failure?.data;
      const submittedIndex =
        data && typeof data === 'object' && 'position' in data
          ? data.position
          : undefined;
      // The server numbers only the measurements included in the save.
      const position =
        typeof submittedIndex === 'number'
          ? rows.findIndex((row) => row === included[submittedIndex])
          : -1;
      const changed = failure?.code === 'LAB_MARKER_CHANGED';
      const unavailable = failure?.code === 'LAB_MARKER_UNAVAILABLE';
      if (
        status === 400 &&
        (changed || unavailable || failure?.code === 'LAB_MARKER_NAME_TAKEN') &&
        rows[position] &&
        !rows[position].saved
      ) {
        setUncertain(false);
        setSubmitted(null);
        if (changed || unavailable) patch(position, { changingMarker: true });
        const params = { number: position + 1 };
        if (unavailable) {
          setError(
            t(
              'labs.report.markerUnavailable',
              'Measurement {{number}} uses a marker that is no longer available. Select a replacement.',
              params
            )
          );
        } else if (changed) {
          setError(
            t(
              'labs.report.markerChanged',
              'Check the marker for measurement {{number}}. For a repeat, select the same marker or use the exact same name.',
              params
            )
          );
        } else {
          setError(
            t(
              'labs.report.nameTaken',
              'Measurement {{number}} uses a name reserved for a built-in marker. Choose that marker or change the name.',
              params
            )
          );
        }
        return;
      }
      if (status === 409 || status === 404 || status === 403) {
        setStale(true);
        setError(
          status === 403
            ? t(
                'labs.report.denied',
                'You no longer have permission to change these results.'
              )
            : t(
                'labs.report.conflict',
                'This report changed or is unavailable. Close and reopen it before editing.'
              )
        );
      } else if (
        status !== undefined &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        !uncertain
      ) {
        setSubmitted(null);
        setError(
          t(
            'labs.report.invalid',
            'Check the measurements, units and collection details.'
          )
        );
      } else {
        // Retrying an unknown outcome must use the same key and exact payload.
        setUncertain(true);
        setError(
          t(
            'labs.report.uncertain',
            'Save could not be confirmed. Retry this same request or close and check your history.'
          )
        );
      }
    } finally {
      pending.current = false;
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <DialogContent
        className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-2xl"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>
            {submitted
              ? t('labs.report.review', 'Review report')
              : csvRows
                ? t('labs.report.csv', 'Import lab results from CSV')
                : original
                  ? t('labs.report.edit', 'Edit report')
                  : t('labs.add', 'Add lab result')}
          </DialogTitle>
        </DialogHeader>
        <div
          key={submitted ? 'review' : 'entry'}
          className="min-h-0 space-y-4 overflow-y-auto px-1 pb-2"
        >
          {submitted ? (
            <div className="space-y-3">
              <p className="text-sm font-medium break-words">
                {[
                  submitted.body.lab_name === undefined
                    ? original?.lab_name
                    : submitted.body.lab_name,
                  submitted.body.entry_date,
                  formatLabTime(submitted.body.collected_time, timeFormat),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {original && original.origin !== 'manual' && (
                <p className="text-sm">
                  {t(
                    'labs.report.imported',
                    'This is an imported report. Clearing imports also removes measurements added here.'
                  )}
                </p>
              )}
              {removed.length > 0 && (
                <p className="text-sm text-destructive">
                  {t(
                    'labs.report.removed',
                    'Measurements to remove: {{total}}',
                    { total: removed.length }
                  )}
                </p>
              )}
              {(changedLab || changedDay) && (
                <p className="text-sm">
                  {t(
                    'labs.report.replace',
                    'Changes to the lab or date apply to every measurement in this report.'
                  )}
                </p>
              )}
              {possibleRepeat && (
                <p
                  role="alert"
                  className="rounded-lg border border-amber-500 p-3 text-sm"
                >
                  {t(
                    'labs.report.repeat',
                    'A report with these collection details and measurements already exists. Save anyway creates a separate report.'
                  )}
                </p>
              )}
              {submitted.body.results.some((r) => r.ranges) && (
                <ReportRangeNotice />
              )}
              <ul className="divide-y rounded-lg border">
                {submitted.body.results.map((result, i) => {
                  const row = included[i];
                  if (!row) return null;
                  const rowDay = changedDay
                    ? date
                    : (row.saved?.entry_date ?? date);
                  const rowLab =
                    changedLab || !row.saved ? lab : (row.saved.lab_name ?? '');
                  const range = formatLabRange(
                    result.ref_range_low,
                    result.ref_range_high,
                    result.unit ?? ''
                  );
                  return (
                    <li
                      key={row.key}
                      className="space-y-1 p-3 text-sm break-words"
                    >
                      <LabCsvSource row={row} expected={expected(row)} review />
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>
                          {row.marker?.name}
                          {row.marker && <MarkerKind kind={row.marker.kind} />}
                        </span>
                        <strong>{labResultText(result)}</strong>
                      </div>
                      {!row.text && (
                        <LabUnitNotice
                          marker={row.marker}
                          destinationKey={
                            row.marker?.kind === 'builtin'
                              ? row.marker.key
                              : null
                          }
                          customId={
                            row.marker?.kind === 'custom' ? row.marker.id : null
                          }
                          markers={markers}
                          saved={row.saved}
                          unit={row.unit}
                        />
                      )}
                      {(rowDay !== date || rowLab !== lab) && (
                        <p>{[rowLab, rowDay].filter(Boolean).join(' · ')}</p>
                      )}
                      <LabRangeBar
                        qualified={!!result.value_text}
                        value={result.value_numeric}
                        markerKey={result.marker_key}
                        unit={result.unit}
                        ranges={result.ranges}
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
                      <LabFastingBadge fasting={result.fasting} />
                      {result.notes && <p>{result.notes}</p>}
                    </li>
                  );
                })}
              </ul>
              {skipped.length > 0 && (
                <p className="text-sm break-words">
                  {t('labs.report.skipped', 'Skipped rows')}
                  {' · '}
                  {skipped
                    .map((r) => [r.csv?.number, r.csv?.name].join(' '))
                    .join(', ')}
                </p>
              )}
              {duplicates.size > 0 && (
                <div className="space-y-2 rounded-lg border border-amber-500 p-3 text-sm">
                  <p>
                    {t(
                      'labs.report.duplicates',
                      'Repeated measurements will be saved separately.'
                    )}{' '}
                    {included
                      .filter(
                        (_, i) =>
                          duplicates.has(identities[i] ?? null) &&
                          identities.indexOf(identities[i] ?? null) === i
                      )
                      .map((row) => row.marker?.name)
                      .join(', ')}
                  </p>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={save.isPending || stale}
                      checked={confirmed}
                      onChange={(e) =>
                        setConfirmedRows(e.target.checked ? repeatedRows : null)
                      }
                    />
                    {t(
                      'labs.report.keepDuplicates',
                      "I know what I'm doing. Keep repeated measurements."
                    )}
                  </label>
                </div>
              )}
            </div>
          ) : (
            <fieldset disabled={check.isPending} className="min-w-0 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Label className="col-span-2 grid gap-2 sm:col-span-1">
                  {t('labs.labName', 'Lab')}
                  <Input
                    maxLength={200}
                    value={lab}
                    onChange={(e) => setLab(e.target.value)}
                  />
                </Label>
                <Label className="grid min-w-0 gap-2">
                  {t('labs.report.date', 'Collection date')}
                  <Input
                    type="date"
                    max={preserveDay && date > today ? date : today}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Label>
                <div className="grid min-w-0 gap-2">
                  <Label id="lab-collection-time">
                    {t('labs.report.time', 'Time (optional)')}
                  </Label>
                  <TimeInput
                    disabled={check.isPending}
                    aria-labelledby="lab-collection-time"
                    value={time}
                    onChange={setTime}
                  />
                </div>
              </div>
              {rows.map((row, i) => {
                const bounds = reportBounds(row);
                const previous = !csvRows && previousReference(row, markers);
                const change = (fields: Partial<ReportRow>) => patch(i, fields);
                const issue = prepared[i]?.error;
                return (
                  <fieldset
                    key={row.key}
                    id={'measurement-' + row.key}
                    tabIndex={-1}
                    className="min-w-0 space-y-3 rounded-lg border p-3"
                  >
                    <legend className="px-1 text-xs text-muted-foreground">
                      {t('labs.report.measurement', 'Measurement {{number}}', {
                        number: i + 1,
                      })}
                    </legend>
                    <LabCsvSource
                      row={row}
                      change={change}
                      expected={expected(row)}
                    />
                    {!row.skipped && (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <strong className="min-w-0 break-words">
                            {row.marker?.name}
                            {row.marker && (
                              <MarkerKind kind={row.marker.kind} />
                            )}
                          </strong>
                          <div className="ml-auto flex items-center">
                            {row.marker &&
                              !row.saved &&
                              !row.changingMarker && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    change({ changingMarker: true })
                                  }
                                >
                                  {t('labs.changeMarker', 'Change')}
                                </Button>
                              )}
                            {!row.csv && rows.length > 1 && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={t(
                                  'labs.report.remove',
                                  'Remove measurement {{number}}',
                                  { number: i + 1 }
                                )}
                                onClick={() =>
                                  setRows((prev) =>
                                    prev.filter((r) => r.key !== row.key)
                                  )
                                }
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            )}
                          </div>
                        </div>
                        {!row.marker || row.changingMarker ? (
                          <LabMarkerSearch
                            markers={markers}
                            labels={labels}
                            initialQuery={
                              row.csv && canRememberLabName(row.csv)
                                ? row.csv.name
                                : ''
                            }
                            autoFocus={!row.csv}
                            onChoose={(marker) =>
                              row.csv
                                ? change(chooseCsvMarker(row, marker))
                                : change(
                                    chooseReportMarker(
                                      row,
                                      marker,
                                      markers,
                                      sex
                                    )
                                  )
                            }
                          />
                        ) : (
                          <>
                            <LabFastingControl
                              id={'fasting-' + row.key}
                              value={row.fasting ?? null}
                              disabled={check.isPending}
                              onChange={(fasting) => change({ fasting })}
                            />
                            {!row.text && prepared[i]?.result?.value_text && (
                              <span>{prepared[i]?.result?.value_text}</span>
                            )}
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                              <Label className="grid gap-2">
                                {t('labs.value', 'Result')}
                                <Input
                                  inputMode={row.text ? 'text' : 'decimal'}
                                  maxLength={200}
                                  value={row.value}
                                  onChange={(e) =>
                                    change({ value: e.target.value })
                                  }
                                />
                              </Label>
                              <Label className="grid gap-2">
                                {t('labs.unit', 'Unit')}
                                <Input
                                  maxLength={40}
                                  value={row.unit}
                                  onBlur={() => {
                                    // Bind printed bounds only after the first complete unit.
                                    if (
                                      !row.boundsUnit?.trim() &&
                                      row.unit.trim() &&
                                      (row.low || row.high)
                                    )
                                      change({ boundsUnit: row.unit.trim() });
                                    if (
                                      row.csv &&
                                      !row.bandsUnit &&
                                      row.unit.trim()
                                    )
                                      change({ bandsUnit: row.unit.trim() });
                                  }}
                                  onChange={(e) =>
                                    change({
                                      unit: e.target.value,
                                      unitEdited: true,
                                    })
                                  }
                                />
                              </Label>
                              <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1 sm:mt-5">
                                <input
                                  type="checkbox"
                                  checked={row.text}
                                  onChange={(e) =>
                                    change({ text: e.target.checked })
                                  }
                                />
                                {t('labs.report.text', 'Text result')}
                              </label>
                            </div>
                            <LabRangeFields row={row} change={change} />
                            {!row.text && (
                              <LabUnitNotice
                                marker={row.marker}
                                destinationKey={
                                  row.marker?.kind === 'builtin'
                                    ? row.marker.key
                                    : null
                                }
                                customId={
                                  row.marker?.kind === 'custom'
                                    ? row.marker.id
                                    : null
                                }
                                markers={markers}
                                saved={row.saved}
                                unit={row.unit}
                              />
                            )}
                            {previous && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => change(copyReference(previous))}
                              >
                                {t(
                                  'labs.report.copyReference',
                                  'Use previous reference {{range}}',
                                  {
                                    range: formatLabRange(
                                      previous.ref_range_low,
                                      previous.ref_range_high,
                                      previous.unit
                                    ),
                                  }
                                )}
                              </Button>
                            )}
                            <details
                              open={
                                !!(
                                  row.referenceSource ||
                                  row.saved?.notes ||
                                  row.saved?.ref_range_low != null ||
                                  row.saved?.ref_range_high != null
                                )
                              }
                            >
                              <summary className="cursor-pointer text-sm text-muted-foreground">
                                {t(
                                  'labs.report.more',
                                  'Reference range and notes'
                                )}
                              </summary>
                              <div className="mt-3 grid grid-cols-2 gap-3">
                                <Label className="grid gap-2">
                                  {t('labs.rangeLow', 'Low')}
                                  <Input
                                    inputMode="decimal"
                                    value={bounds.low}
                                    onChange={(e) =>
                                      change({
                                        ...bounds,
                                        boundsUnit: row.unit,
                                        low: e.target.value,
                                      })
                                    }
                                  />
                                </Label>
                                <Label className="grid gap-2">
                                  {t('labs.rangeHigh', 'High')}
                                  <Input
                                    inputMode="decimal"
                                    value={bounds.high}
                                    onChange={(e) =>
                                      change({
                                        ...bounds,
                                        boundsUnit: row.unit,
                                        high: e.target.value,
                                      })
                                    }
                                  />
                                </Label>
                                <Label className="col-span-2 grid gap-2">
                                  {t('labs.notes', 'Notes')}
                                  <Textarea
                                    maxLength={2000}
                                    value={row.notes}
                                    onChange={(e) =>
                                      change({ notes: e.target.value })
                                    }
                                  />
                                </Label>
                              </div>
                            </details>
                          </>
                        )}
                        {(attempted || row.csv) && issue && (
                          <p className="text-sm text-destructive">
                            {issue === 'decimal'
                              ? t(
                                  'labs.report.ambiguousEdit',
                                  'Use an unambiguous number, such as 1234 for a whole number or 1.2340 for a decimal.'
                                )
                              : issue === 'unit'
                                ? t(
                                    'labs.report.checkUnit',
                                    'Enter a unit of up to 40 characters.'
                                  )
                                : issue === 'columns'
                                  ? t(
                                      'labs.report.checkCells',
                                      'Check the original cells or skip this row.'
                                    )
                                  : issue === 'marker'
                                    ? t(
                                        'labs.report.pick',
                                        'Choose a measurement.'
                                      )
                                    : issue === 'bands'
                                      ? t(
                                          'labs.report.invalidBands',
                                          'Check the unit and ranges. Use fully nested intervals or separate intervals that do not overlap.'
                                        )
                                      : issue === 'range'
                                        ? t(
                                            'labs.rangeInvalid',
                                            'Enter numbers, with the low value not above the high value.'
                                          )
                                        : t(
                                            'labs.report.value',
                                            'Enter a number or select Text result.'
                                          )}
                          </p>
                        )}
                      </>
                    )}
                  </fieldset>
                );
              })}
              {!csvRows && (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={rows.length >= 200}
                  onClick={() => setRows((prev) => [...prev, newRow()])}
                >
                  <Plus className="mr-2 size-4" />
                  {t('labs.report.another', 'Add another measurement')}
                </Button>
              )}
            </fieldset>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="items-center gap-2">
          <span className="mr-auto text-sm text-muted-foreground">
            {csvRows
              ? t(
                  'labs.report.csvCount',
                  '{{total}} included · {{skipped}} skipped',
                  { total: included.length, skipped: skipped.length }
                )
              : t('labs.report.count', 'Measurements: {{total}}', {
                  total: rows.length,
                })}
          </span>
          <Button
            variant="outline"
            disabled={save.isPending || check.isPending}
            onClick={() => {
              if (submitted && !uncertain && !stale) {
                setSubmitted(null);
                setError('');
              } else onClose();
            }}
          >
            {submitted && !uncertain && !stale
              ? t('common.back', 'Back')
              : t('common.cancel', 'Cancel')}
          </Button>
          {submitted ? (
            <Button
              disabled={
                save.isPending || stale || (duplicates.size > 0 && !confirmed)
              }
              onClick={submit}
            >
              {uncertain
                ? t('common.retry', 'Retry')
                : possibleRepeat
                  ? t('labs.report.anyway', 'Save anyway')
                  : t('common.save', 'Save')}
            </Button>
          ) : (
            <Button
              disabled={check.isPending || !included.length}
              onClick={review}
            >
              {t('labs.report.review', 'Review report')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
