import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import i18n from 'i18next';
import { HttpApiError } from '@/api/api';
import { labMarkerAliasLookups } from '@workspace/shared';
import * as labApi from '@/api/Labs/labResultsApi';
import { labKeys } from '@/api/keys/labs';
import type {
  CreateLabResultBody,
  ImportLabReportBody,
  LabMarkerRef,
  MergeLabMarkersBody,
  UpdateLabResultBody,
} from '@workspace/shared';

export { LAB_HISTORY_LIMIT } from '@/api/Labs/labResultsApi';

// Anything that changes a result also changes the marker list (a custom marker
// appears or goes), the newest-result list and every marker's history, so the
// whole family refreshes together.
export const invalidateLabs = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: labKeys.all });

export const useLabMarkers = (owner: string) =>
  useQuery({
    queryKey: [...labKeys.markers(), owner],
    queryFn: () => labApi.listLabMarkers(owner),
    meta: {
      errorMessage: i18n.t(
        'labs.loadFailed',
        'Could not load your lab results.'
      ),
    },
  });

export const useLatestLabResults = (owner: string) =>
  useQuery({
    queryKey: [...labKeys.latest(), owner],
    queryFn: () => labApi.listLatestLabResults(owner),
    meta: {
      errorMessage: i18n.t(
        'labs.loadFailed',
        'Could not load your lab results.'
      ),
    },
  });

/** The newest results of one marker (up to `LAB_HISTORY_LIMIT`); `marker` is `builtin:<key>` or `custom:<uuid>`. */
export const useLabHistory = (
  query: labApi.LabHistoryQuery | null,
  marker: string,
  owner: string
) =>
  useQuery({
    queryKey: [...labKeys.history(marker), owner],
    queryFn: () =>
      labApi.listLabResults(
        { ...query, limit: labApi.LAB_HISTORY_LIMIT },
        owner
      ),
    enabled: query !== null,
    meta: {
      errorMessage: i18n.t(
        'labs.loadFailed',
        'Could not load your lab results.'
      ),
    },
  });

/** Every result (up to `LAB_HISTORY_LIMIT`), for the by-date view. */
export const useAllLabResults = (owner: string, enabled = true) =>
  useQuery({
    queryKey: [...labKeys.allResults(), owner],
    queryFn: () => labApi.listAllLabResults(owner),
    enabled,
    meta: {
      errorMessage: i18n.t(
        'labs.loadFailed',
        'Could not load your lab results.'
      ),
    },
  });

/** The other names saved by merges; imports use them to pick a marker. */
export const useLabMarkerAliases = (owner: string) =>
  useQuery({
    queryKey: [...labKeys.aliases(), owner],
    queryFn: () => labApi.listLabMarkerAliases(owner),
    // A server older than aliases answers 404; import then works as before.
    // No error message, so a failed read shows nothing.
    retry: false,
  });

/** The user's own names for built-in markers, shown in place of the catalog names. */
export const useLabMarkerNames = (owner: string) =>
  useQuery({
    queryKey: [...labKeys.names(), owner],
    queryFn: () => labApi.listLabMarkerNames(owner),
    // A server older than built-in names answers 404; the catalog names stay.
    retry: false,
  });

/**
 * Names a built-in marker (`name` null goes back to the catalog name). A name
 * another marker has is a 409.
 */
export const useRenameBuiltinLabMarker = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      key,
      name,
    }: {
      key: string;
      name: string | null;
    }): Promise<void> => {
      if (name === null) await labApi.deleteLabMarkerName(key, owner);
      else await labApi.setLabMarkerName(key, name, owner);
    },
    onSuccess: () => invalidateLabs(queryClient),
    meta: { silentError: true },
  });
};

/** Moves one result to another marker. */
export const useMoveLabResult = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to }: { id: string; to: LabMarkerRef }) =>
      labApi.moveLabResult(id, to, owner),
    onSuccess: () => invalidateLabs(queryClient),
    meta: {
      errorMessage: i18n.t('labs.move.failed', 'Could not move the result.'),
    },
  });
};

export const isLabConflict = (error: unknown): boolean =>
  error instanceof HttpApiError && error.status === 409;

/** Whether a rename failed because the user has a marker with that name. */
export const labMarkerNameTaken = isLabConflict;

/** Renames one of the user's own markers. A taken name is a 409. */
export const useRenameLabMarker = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      labApi.updateLabMarker(id, { name }, owner),
    onSuccess: () => invalidateLabs(queryClient),
    meta: { silentError: true },
  });
};

/** Previews (`dry_run`) or runs a merge of markers. */
export const useMergeLabMarkers = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: MergeLabMarkersBody) =>
      labApi.mergeLabMarkers(body, owner),
    // A failed merge may still have moved results, so a real merge refreshes
    // the lab data whichever way it ends.
    onSettled: (_data, _error, body) => {
      if (!body.dry_run) return invalidateLabs(queryClient);
    },
    meta: {
      errorMessage: i18n.t(
        'labs.merge.failed',
        'The merge may not have finished. Your markers were refreshed; check them before trying again.'
      ),
    },
  });
};

export const useSaveLabResult = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id?: string;
      body: CreateLabResultBody | UpdateLabResultBody;
    }) =>
      id
        ? labApi.updateLabResult(id, body as UpdateLabResultBody, owner)
        : labApi.createLabResult(body as CreateLabResultBody, owner),
    onSuccess: () => invalidateLabs(queryClient),
    onError: (error, { id }) => {
      if (id && isLabConflict(error)) {
        return invalidateLabs(queryClient);
      }
    },
    meta: {
      errorMessage: i18n.t('labs.saveFailed', 'Could not save the lab result'),
    },
  });
};

export const useDeleteLabResult = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => labApi.deleteLabResult(id, owner),
    onSuccess: () => invalidateLabs(queryClient),
    meta: {
      errorMessage: i18n.t('labs.deleteFailed', 'Could not delete the result'),
    },
  });
};

export const useDeleteLabMarker = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      marker: { markerId: string } | { markerKey: string }
    ): Promise<void> => {
      if ('markerId' in marker) {
        await labApi.deleteLabMarker(marker.markerId, owner);
      } else {
        await labApi.deleteBuiltinMarkerResults(marker.markerKey, owner);
      }
    },
    onSuccess: () => invalidateLabs(queryClient),
    meta: {
      errorMessage: i18n.t(
        'labs.deleteMarkerFailed',
        'Could not delete the marker'
      ),
    },
  });
};

export const useDeleteLabImports = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => labApi.deleteLabImports(owner),
    onSuccess: () => invalidateLabs(queryClient),
    meta: {
      errorMessage: i18n.t(
        'labs.import.deleteFailed',
        'Could not delete the imported results'
      ),
    },
  });
};

/** Reads a report; the rows come back for review and nothing is saved. */
export const useScanLabReport = (owner: string) =>
  useMutation({
    mutationFn: ({
      document,
      mimeType,
    }: {
      document: string;
      mimeType: string;
    }) => labApi.scanLabReport(document, mimeType, owner),
    // No toast: the import dialog shows a failure inline, and only for the
    // report it is still showing.
    meta: { silentError: true },
  });

/**
 * Whether a failed save may still have been stored: a network error, a timeout
 * or a server error can come after the server committed. Only a definitive
 * refusal on the first attempt leaves the draft editable.
 */
export const saveMayHaveLanded = (error: unknown): boolean =>
  !(
    error instanceof HttpApiError &&
    error.status >= 400 &&
    error.status !== 408 &&
    error.status < 500
  );

export const useImportLabReport = (owner: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ImportLabReportBody) =>
      labApi.importLabReport(body, owner),
    onSuccess: () => invalidateLabs(queryClient),
    // The dialog knows whether the user is still reviewing this report.
    meta: { silentError: true },
  });
};

export type LabReportSubmission = Parameters<typeof labApi.saveLabReport>[0];
export const labReportError = (cause: unknown) =>
  cause instanceof HttpApiError ? cause : undefined;

export const REPORT_PAGE_SIZE = 20;
export const useLabReports = (offset: number, owner: string) =>
  useQuery({
    queryKey: [...labKeys.reports(offset), owner],
    queryFn: async () => {
      try {
        return await labApi.listLabReports(offset, REPORT_PAGE_SIZE + 1, owner);
      } catch (error) {
        // Older servers still support individual measurements.
        if (error instanceof HttpApiError && error.status === 404) return null;
        throw error;
      }
    },
    retry: false,
  });

export const useLabReport = (id: string, owner: string, enabled: boolean) =>
  useQuery({
    queryKey: [...labKeys.report(id), owner],
    queryFn: () => labApi.getLabReport(id, owner),
    enabled,
    staleTime: 0,
    retry: false,
  });

export const useSaveLabReport = (owner: string) => {
  const client = useQueryClient();
  return useMutation({
    // Never queue a confirmed write to run later after the editor closes.
    networkMode: 'always',
    meta: { silentError: true },
    mutationFn: (request: Parameters<typeof labApi.saveLabReport>[0]) =>
      labApi.saveLabReport(request, owner),
    onSettled: () => invalidateLabs(client),
    retry: false,
  });
};

export const useDeleteLabReport = (owner: string) => {
  const client = useQueryClient();
  return useMutation({
    meta: { silentError: true },
    mutationFn: (request: Parameters<typeof labApi.deleteLabReport>[0]) =>
      labApi.deleteLabReport(request, owner),
    onSettled: () => invalidateLabs(client),
    retry: false,
  });
};

// Read-only POSTs keep names and lab values out of URLs and query keys.
export function useLabCsvPreview(owner: string) {
  const client = useQueryClient();
  const refresh = useMutation({
    networkMode: 'always',
    retry: false,
    meta: { silentError: true },
    mutationFn: async (names: string[]) => {
      // A rename or a newly created custom marker can change an exact match
      // into an ambiguous one. Refresh the same owner-scoped data the picker uses.
      const [saved, aliases, displayNames, custom, latest] = await Promise.all([
        names.length ? labApi.lookupLabAliases(owner, names) : [],
        labApi.listLabMarkerAliases(owner),
        labApi.listLabMarkerNames(owner),
        labApi.listLabMarkers(owner, true),
        labApi.listLatestLabResults(owner, true),
      ]);
      return {
        saved,
        displayNames,
        custom,
        latest,
        merged: labMarkerAliasLookups(aliases ?? [], displayNames ?? []),
      };
    },
  });
  // Publish a complete catalog only after all reads succeed. A failed preview
  // should leave the page usable. Per-call callbacks stop on dialog unmount.
  const lookup = (names: string[]) =>
    refresh.mutateAsync(names, {
      onSuccess: ({ displayNames, custom, latest }) => {
        client.setQueryData([...labKeys.names(), owner], displayNames);
        client.setQueryData([...labKeys.markers(), owner], custom);
        client.setQueryData([...labKeys.latest(), owner], latest);
      },
    });
  const check = useMutation({
    networkMode: 'always',
    retry: false,
    meta: { silentError: true },
    mutationFn: (body: Parameters<typeof labApi.checkLabDuplicate>[1]) =>
      labApi.checkLabDuplicate(owner, body),
  });
  return { lookup, check };
}
