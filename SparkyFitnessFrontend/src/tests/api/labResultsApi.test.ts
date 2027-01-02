import {
  previewClinicalRecords,
  executeClinicalImport,
} from '@/api/ClinicalRecords/clinicalRecordsApi';
import { getProfileData } from '@/api/Settings/profileService';
import {
  importLabReport,
  saveLabReport,
  deleteLabReport,
  scanLabReport,
  deleteLabImports,
  deleteBuiltinMarkerResults,
  deleteLabResult,
  deleteLabMarker,
} from '@/api/Labs/labResultsApi';
import { HttpApiError, apiCall } from '@/api/api';

jest.mock('@/api/api', () => {
  class HttpApiError extends Error {
    constructor(
      message: string,
      readonly status: number
    ) {
      super(message);
    }
  }
  return { apiCall: jest.fn(), HttpApiError };
});

const mockApiCall = apiCall as jest.Mock;
const JOB = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const report = { lab_name: 'Lab', collected_on: null, results: [] };

beforeEach(() => {
  jest.useFakeTimers();
  mockApiCall.mockReset();
});
afterEach(() => jest.useRealTimers());

it('leaves import save errors to the active profile and review', async () => {
  await importLabReport(
    {
      entry_date: '2026-02-01',
      results: [{ marker_key: 'hdl', unit: 'mg/dL', value_numeric: 62 }],
    },
    'owner'
  );
  expect(mockApiCall).toHaveBeenCalledWith(
    '/v2/lab-results/imports',
    expect.objectContaining({
      headers: { 'x-on-behalf-of-user-id': 'owner' },
      suppressErrorToast: true,
    })
  );
});

it('polls the job until the report is done', async () => {
  mockApiCall
    .mockResolvedValueOnce({ job_id: JOB })
    .mockResolvedValueOnce({ status: 'running' })
    .mockResolvedValueOnce({ status: 'done', report });
  const promise = scanLabReport('doc', 'application/pdf', 'owner');
  await jest.advanceTimersByTimeAsync(20_000);
  await expect(promise).resolves.toEqual({ report });
});

it('throws the failure with its status', async () => {
  mockApiCall.mockResolvedValueOnce({ job_id: JOB }).mockResolvedValueOnce({
    status: 'failed',
    http_status: 504,
    error: 'The AI provider timed out.',
  });
  const promise = scanLabReport('doc', 'application/pdf', 'owner');
  const assertion = expect(promise).rejects.toMatchObject({
    status: 504,
    message: 'The AI provider timed out.',
  });
  await jest.advanceTimersByTimeAsync(20_000);
  await assertion;
});

it('falls back to the single request on a server without job routes', async () => {
  mockApiCall
    .mockRejectedValueOnce(new HttpApiError('nope', 404))
    .mockResolvedValueOnce({ report });
  await expect(
    scanLabReport('doc', 'application/pdf', 'owner')
  ).resolves.toEqual({
    report,
  });
  expect(mockApiCall.mock.calls[1]![0]).toBe('/v2/lab-reports/scan');
});

it('asks again after a proxy error while the job runs, without starting a second scan', async () => {
  mockApiCall
    .mockResolvedValueOnce({ job_id: JOB })
    .mockRejectedValueOnce(new HttpApiError('bad gateway', 502))
    .mockResolvedValueOnce({ status: 'done', report });
  const promise = scanLabReport('doc', 'application/pdf', 'owner');
  await jest.advanceTimersByTimeAsync(30_000);
  await expect(promise).resolves.toEqual({ report });
  const starts = mockApiCall.mock.calls.filter(
    (c) => c[0] === '/v2/lab-reports/scan-jobs'
  );
  expect(starts).toHaveLength(1);
});

it('stops on an error that will not pass', async () => {
  mockApiCall
    .mockResolvedValueOnce({ job_id: JOB })
    .mockRejectedValueOnce(new HttpApiError('gone', 404));
  const promise = scanLabReport('doc', 'application/pdf', 'owner');
  const assertion = expect(promise).rejects.toMatchObject({ status: 404 });
  await jest.advanceTimersByTimeAsync(20_000);
  await assertion;
});

it('gives up at the deadline and aborts the request still waiting', async () => {
  mockApiCall.mockResolvedValueOnce({ job_id: JOB });
  mockApiCall.mockImplementation(
    (_url: string, options?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () =>
          reject(new Error('aborted'))
        );
      })
  );
  const promise = scanLabReport('doc', 'application/pdf', 'owner');
  const assertion = expect(promise).rejects.toMatchObject({ status: 504 });
  await jest.advanceTimersByTimeAsync(36 * 60_000);
  await assertion;
});

it('leaves report write errors to the editor and delete confirmation', async () => {
  await saveLabReport(
    {
      id: JOB,
      body: {
        revision: 1,
        results: [{ marker_key: 'hdl', unit: 'mg/dL', value_numeric: 62 }],
      },
    },
    'owner'
  );
  await deleteLabReport({ id: JOB, revision: 2 }, 'owner');
  expect(mockApiCall).toHaveBeenCalledTimes(2);
  for (const [, options] of mockApiCall.mock.calls)
    expect(options.suppressErrorToast).toBe(true);
});

it('pins single and bulk deletion to the owner on screen', async () => {
  await deleteLabImports('owner');
  await deleteBuiltinMarkerResults('hdl', 'owner');
  await deleteLabResult('result', 'owner');
  await deleteLabMarker('custom', 'owner');
  expect(mockApiCall).toHaveBeenCalledTimes(4);
  for (const [, options] of mockApiCall.mock.calls)
    expect(options.headers).toEqual({ 'x-on-behalf-of-user-id': 'owner' });
});

it('keeps reference presets and both clinical import steps on the profile being reviewed', async () => {
  mockApiCall.mockResolvedValueOnce({ id: 'owner' });
  await getProfileData('owner');
  await previewClinicalRecords(new File([], 'report.xml'), 'owner');
  await executeClinicalImport({ labs: [] }, 'owner');
  expect(mockApiCall.mock.calls.map(([, opts]) => opts.headers)).toEqual(
    Array(3).fill({ 'x-on-behalf-of-user-id': 'owner' })
  );
});

it('rejects a different active profile before using its reference defaults', async () => {
  mockApiCall.mockResolvedValueOnce({ id: 'other', gender: 'male' });
  await expect(getProfileData('owner')).rejects.toThrow(
    'active profile changed'
  );
});
