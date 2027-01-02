import { forProfile } from '@/utils/forProfile';
import i18n from 'i18next';
import { HttpApiError, apiCall } from '@/api/api';
import {
  labReportScanJobStartSchema,
  labReportScanJobStatusSchema,
} from '@workspace/shared';
import type {
  CreateLabReportBody,
  CreateLabCsvReportBody,
  LabAlias,
  UpdateLabReportBody,
  LabReportSummary,
  LabReportDetail,
  CreateLabResultBody,
  DeleteLabImportsResponse,
  DeleteMarkerResultsResponse,
  ImportLabReportBody,
  ImportLabReportResponse,
  LabMarkerAliasResponse,
  LabMarkerNameResponse,
  LabMarkerRef,
  LabMarkerResponse,
  LabReportScanJobStart,
  LabReportScanResponse,
  LabResultResponse,
  MergeLabMarkersBody,
  MergeLabMarkersResponse,
  UpdateLabMarkerBody,
  UpdateLabResultBody,
} from '@workspace/shared';

/** The most results one history request returns (the newest ones). */
export const LAB_HISTORY_LIMIT = 5000;

export interface LabHistoryQuery {
  markerKey?: string;
  markerId?: string;
  limit?: number;
}

// Pin draft data and retry keys to the profile that opened the editor,
// even when a different tab switches the active profile cookie.

export const listLabMarkers = (
  owner: string,
  suppressErrorToast = false
): Promise<LabMarkerResponse[]> =>
  apiCall('/v2/lab-results/markers', {
    headers: forProfile(owner),
    suppressErrorToast,
    method: 'GET',
  });

/** The newest result of every marker. */
export const listLatestLabResults = (
  owner: string,
  suppressErrorToast = false
): Promise<LabResultResponse[]> =>
  apiCall('/v2/lab-results/latest', {
    headers: forProfile(owner),
    suppressErrorToast,
    method: 'GET',
  });

export const listLabResults = (
  query: LabHistoryQuery,
  owner: string
): Promise<LabResultResponse[]> =>
  apiCall('/v2/lab-results/entries', {
    headers: forProfile(owner),
    method: 'GET',
    params: query,
  });

export const createLabResult = (
  body: CreateLabResultBody,
  owner: string
): Promise<LabResultResponse> =>
  apiCall('/v2/lab-results/entries', {
    headers: forProfile(owner),
    method: 'POST',
    body,
  });

export const updateLabResult = (
  id: string,
  body: UpdateLabResultBody,
  owner: string
): Promise<LabResultResponse> =>
  apiCall(`/v2/lab-results/entries/${id}`, {
    headers: forProfile(owner),
    method: 'PUT',
    body,
  });

export const deleteLabResult = (id: string, owner: string): Promise<void> =>
  apiCall(`/v2/lab-results/entries/${id}`, {
    headers: forProfile(owner),
    method: 'DELETE',
  });

export const deleteLabMarker = (id: string, owner: string): Promise<void> =>
  apiCall(`/v2/lab-results/markers/${id}`, {
    headers: forProfile(owner),
    method: 'DELETE',
  });

export const updateLabMarker = (
  id: string,
  body: UpdateLabMarkerBody,
  owner: string
): Promise<LabMarkerResponse> =>
  apiCall(`/v2/lab-results/markers/${id}`, {
    headers: forProfile(owner),
    method: 'PUT',
    body,
    // The rename dialog shows a taken name inline.
    suppressErrorToast: true,
  });

/** Every result, newest first (up to `LAB_HISTORY_LIMIT`), for the by-date view. */
export const listAllLabResults = (
  owner: string
): Promise<LabResultResponse[]> =>
  apiCall('/v2/lab-results/entries', {
    headers: forProfile(owner),
    method: 'GET',
    params: { limit: LAB_HISTORY_LIMIT },
  });

export const mergeLabMarkers = (
  body: MergeLabMarkersBody,
  owner: string
): Promise<MergeLabMarkersResponse> =>
  apiCall('/v2/lab-results/markers/merge', {
    headers: forProfile(owner),
    method: 'POST',
    body,
  });

export const listLabMarkerAliases = (
  owner: string
): Promise<LabMarkerAliasResponse[]> =>
  apiCall('/v2/lab-results/markers/aliases', {
    headers: forProfile(owner),
    method: 'GET',
    // Only the import uses them, and works without them.
    suppressErrorToast: true,
  });

export const listLabMarkerNames = (
  owner: string
): Promise<LabMarkerNameResponse[]> =>
  apiCall('/v2/lab-results/markers/names', {
    headers: forProfile(owner),
    method: 'GET',
    // A server older than built-in names answers 404; the catalog names stay.
    suppressErrorToast: true,
  });

export const setLabMarkerName = (
  markerKey: string,
  displayName: string,
  owner: string
): Promise<LabMarkerNameResponse> =>
  apiCall(`/v2/lab-results/markers/names/${encodeURIComponent(markerKey)}`, {
    headers: forProfile(owner),
    method: 'PUT',
    body: { display_name: displayName },
    // The rename dialog shows a taken name inline.
    suppressErrorToast: true,
  });

export const deleteLabMarkerName = (
  markerKey: string,
  owner: string
): Promise<void> =>
  apiCall(`/v2/lab-results/markers/names/${encodeURIComponent(markerKey)}`, {
    headers: forProfile(owner),
    method: 'DELETE',
  });

/** Moves one result to another marker; its values stay as they are. */
export const moveLabResult = (
  id: string,
  to: LabMarkerRef,
  owner: string
): Promise<LabResultResponse> =>
  apiCall(`/v2/lab-results/entries/${id}`, {
    headers: forProfile(owner),
    method: 'PUT',
    body: to.marker_key
      ? { marker_key: to.marker_key }
      : { custom_marker_id: to.custom_marker_id },
  });

const SCAN_POLL_FIRST_MS = 1500;
const SCAN_POLL_MAX_MS = 8000;
/** How long to wait for a model before giving up (the server keeps its own limit). */
const SCAN_WAIT_MS = 35 * 60_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads a report. Nothing is saved; the rows come back for review.
 *
 * The scan runs on the server and is polled, so a slow model is not cut off by
 * a proxy's request timeout. A server that predates the job routes answers 404
 * and the single long request is used instead.
 */
export const scanLabReport = async (
  document: string,
  mimeType: string,
  owner: string
): Promise<LabReportScanResponse> => {
  let started: LabReportScanJobStart;
  try {
    started = labReportScanJobStartSchema.parse(
      await apiCall('/v2/lab-reports/scan-jobs', {
        headers: forProfile(owner),
        method: 'POST',
        body: { document, mime_type: mimeType },
        // The import dialog reports a failure inline for the current report only.
        suppressErrorToast: true,
      })
    );
  } catch (error) {
    if (error instanceof HttpApiError && error.status === 404) {
      return apiCall('/v2/lab-reports/scan', {
        headers: forProfile(owner),
        method: 'POST',
        body: { document, mime_type: mimeType },
        suppressErrorToast: true,
      });
    }
    throw error;
  }

  // One deadline covers the whole wait, including a status request in flight.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), SCAN_WAIT_MS);
  let delay = SCAN_POLL_FIRST_MS;
  try {
    while (!deadline.signal.aborted) {
      await wait(delay);
      delay = Math.min(Math.round(delay * 1.5), SCAN_POLL_MAX_MS);
      if (deadline.signal.aborted) break;
      let raw: unknown;
      try {
        raw = await apiCall(`/v2/lab-reports/scan-jobs/${started.job_id}`, {
          headers: forProfile(owner),
          method: 'GET',
          suppressErrorToast: true,
          signal: deadline.signal,
        });
      } catch (error) {
        if (deadline.signal.aborted) break;
        // The job keeps running on the server, so a blip while asking about it
        // (a proxy 502/503/504, a dropped connection) is asked about again
        // rather than ending the scan. The scan is never submitted twice.
        const transient =
          !(error instanceof HttpApiError) ||
          [502, 503, 504].includes(error.status);
        if (transient) continue;
        throw error;
      }
      const job = labReportScanJobStatusSchema.parse(raw);
      if (job.status === 'done') return { report: job.report };
      if (job.status === 'failed') {
        throw new HttpApiError(job.error, job.http_status);
      }
    }
  } finally {
    clearTimeout(timer);
  }
  throw new HttpApiError(
    i18n.t('labs.import.scanTookTooLong', 'The scan took too long. Try again.'),
    504
  );
};

export const importLabReport = (
  body: ImportLabReportBody,
  owner: string
): Promise<ImportLabReportResponse> =>
  apiCall('/v2/lab-results/imports', {
    headers: forProfile(owner),
    suppressErrorToast: true,
    method: 'POST',
    body,
  });

export const deleteLabImports = (
  owner: string
): Promise<DeleteLabImportsResponse> =>
  apiCall('/v2/lab-results/imports', {
    headers: forProfile(owner),
    method: 'DELETE',
  });

export const deleteBuiltinMarkerResults = (
  markerKey: string,
  owner: string
): Promise<DeleteMarkerResultsResponse> =>
  apiCall('/v2/lab-results/entries', {
    headers: forProfile(owner),
    method: 'DELETE',
    params: { markerKey },
  });

export const listLabReports = (
  offset: number,
  limit: number,
  owner: string
): Promise<LabReportSummary[] | null> =>
  apiCall('/v2/lab-results/reports', {
    suppress404Toast: true,
    headers: forProfile(owner),
    method: 'GET',
    params: { offset, limit },
  });

export const getLabReport = (
  id: string,
  owner: string
): Promise<LabReportDetail> =>
  apiCall(`/v2/lab-results/reports/${id}`, {
    headers: forProfile(owner),
    method: 'GET',
  });

export const saveLabReport = (
  request:
    | { id: string; body: UpdateLabReportBody }
    | { id?: never; body: CreateLabReportBody }
    | { id?: never; csv: true; body: CreateLabCsvReportBody },
  owner: string
): Promise<LabReportDetail> =>
  apiCall(
    request.id
      ? `/v2/lab-results/reports/${request.id}`
      : 'csv' in request
        ? '/v2/lab-results/reports/csv'
        : '/v2/lab-results/reports',
    {
      headers: forProfile(owner),
      suppressErrorToast: true,
      method: request.id ? 'PUT' : 'POST',
      body: request.body,
    }
  );

export const deleteLabReport = (
  {
    id,
    revision,
  }: {
    id: string;
    revision: number;
  },
  owner: string
): Promise<void> =>
  apiCall(`/v2/lab-results/reports/${id}`, {
    headers: forProfile(owner),
    method: 'DELETE',
    suppressErrorToast: true,
    body: { revision },
  });

export const lookupLabAliases = (
  owner: string,
  names: string[]
): Promise<LabAlias[]> =>
  apiCall('/v2/lab-results/marker-aliases/lookup', {
    method: 'POST',
    suppressErrorToast: true,
    headers: forProfile(owner),
    body: { names },
  });
export const checkLabDuplicate = (
  owner: string,
  body: CreateLabReportBody
): Promise<{ duplicate: boolean }> =>
  apiCall('/v2/lab-results/reports/check-duplicate', {
    method: 'POST',
    suppressErrorToast: true,
    headers: forProfile(owner),
    body,
  });
