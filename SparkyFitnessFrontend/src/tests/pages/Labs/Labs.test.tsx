import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import * as labApi from '@/api/Labs/labResultsApi';
import { HttpApiError } from '@/api/api';
import { toast } from '@/hooks/use-toast';
import { parseLabRanges } from '@workspace/shared';
import Labs from '@/pages/Labs/Labs';
import { customMarker, first, result, wrapper } from './labsTestKit';

jest.mock('react-i18next', () =>
  jest.requireActual('@/tests/mocks/reactI18next')
);
jest.mock('@/api/Labs/labResultsApi');
const mockProfile = { activeUserId: 'u1', hasWritePermission: () => true };
jest.mock('@/contexts/ActiveUserContext', () => ({
  useActiveUser: () => mockProfile,
}));
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}));
jest.mock('@/hooks/Settings/useProfile', () => ({
  useProfileQuery: () => ({ data: { gender: 'male' } }),
}));
jest.mock('@/contexts/PreferencesContext', () => ({
  usePreferences: () => ({ timezone: 'UTC', timeFormat: 'HH:mm' }),
}));
jest.mock('@/hooks/use-toast', () => ({ toast: jest.fn() }));
jest.mock('recharts', () => {
  const Passthrough = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ResponsiveContainer: Passthrough,
    LineChart: Passthrough,
    Line: () => null,
    CartesianGrid: () => null,
    ReferenceArea: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
  };
});

const api = jest.mocked(labApi);

const renderPage = () => {
  const { Wrapper } = wrapper();
  return render(<Labs />, { wrapper: Wrapper });
};

beforeEach(() => {
  jest.clearAllMocks();
  api.listLabReports.mockRejectedValue(new HttpApiError('Older server', 404));
  api.listLabMarkerAliases.mockResolvedValue([]);
  api.listLabMarkerNames.mockResolvedValue([]);
  api.listLabMarkers.mockResolvedValue([customMarker()]);
  api.listLatestLabResults.mockResolvedValue([
    result(),
    result({
      id: 'r2',
      marker_key: 'ldl',
      value_numeric: 160,
      unit: 'mg/dL',
      ref_range_low: null,
      ref_range_high: 99,
    }),
  ]);
  api.listLabResults.mockResolvedValue([
    result({ id: 'r0', entry_date: '2026-03-01', value_numeric: 5.4 }),
    result(),
  ]);
});

describe('Labs page', () => {
  it('labels a custom fallback in the status and chart', async () => {
    const latest = result({
      marker_key: null,
      custom_marker_id: customMarker().id,
      unit: 'umol/L',
      value_numeric: 25,
      ref_range_low: null,
      ref_range_high: null,
    });
    api.listLatestLabResults.mockResolvedValue([latest]);
    api.listLabResults.mockResolvedValue([latest]);
    renderPage();
    expect(
      await screen.findByText(/Custom marker default/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('Homocysteine'));
    expect(
      await screen.findByText('Custom marker default')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Sparky preset/)).toBeNull();
  });

  it('explains the shared collection fields on a manual report and omits them on save', async () => {
    const linked = result({
      report_id: 'report',
      report_revision: 3,
      report_origin: 'manual',
      source: 'report',
      lab_name: 'Lab A',
    });
    api.listLabResults.mockResolvedValue([linked]);
    api.listLatestLabResults.mockResolvedValue([linked]);
    api.updateLabResult.mockResolvedValue(linked);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );
    expect(screen.getByLabelText('Date of test')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Lab')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Lab')).toHaveAccessibleDescription(
      /shared by all measurements/
    );
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '5.6' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    const body = first(api.updateLabResult.mock.calls)[1];
    expect(body.value_numeric).toBe(5.6);
    expect(body.report_revision).toBe(3);
    expect(body).not.toHaveProperty('entry_date');
    expect(body).not.toHaveProperty('lab_name');
  });

  it.each(['imported', 'csv', undefined] as const)(
    'can correct the date and lab of an imported result (origin %s)',
    async (report_origin) => {
      const linked = result({
        report_id: 'report',
        report_origin,
        report_revision: report_origin ? 3 : undefined,
        source: 'report',
        lab_name: 'Original',
      });
      api.listLabResults.mockResolvedValue([linked]);
      api.listLatestLabResults.mockResolvedValue([linked]);
      api.updateLabResult.mockResolvedValue(linked);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
      fireEvent.click(
        first(await screen.findAllByRole('button', { name: 'Edit' }))
      );
      const date = screen.getByLabelText('Date of test');
      const lab = screen.getByLabelText('Lab');
      expect(date).not.toHaveAttribute('readonly');
      expect(lab).not.toHaveAttribute('readonly');
      fireEvent.change(date, { target: { value: '2999-06-10' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('The test date cannot be in the future.')
      ).toBeInTheDocument();
      expect(api.updateLabResult).not.toHaveBeenCalled();
      fireEvent.change(date, { target: { value: '2026-06-10' } });
      fireEvent.change(lab, { target: { value: 'Corrected' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
      const body = first(api.updateLabResult.mock.calls)[1];
      expect(body).toMatchObject({
        entry_date: '2026-06-10',
        lab_name: 'Corrected',
      });
      if (report_origin) expect(body.report_revision).toBe(3);
      else expect(body).not.toHaveProperty('report_revision');
    }
  );

  it('requires confirmation before a unit correction clears imported report ranges', async () => {
    const linked = result({
      report_id: 'report',
      report_origin: 'imported',
      report_revision: 4,
      source: 'report',
      original_ranges: null,
      ranges: parseLabRanges('%', { good: '4-6', optimal: '', fair: '' }),
    });
    api.listLabResults.mockResolvedValue([linked]);
    api.listLatestLabResults.mockResolvedValue([linked]);
    api.updateLabResult.mockResolvedValue(linked);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );
    const save = screen.getByRole('button', { name: 'Save' });
    const unit = screen.getByLabelText('Unit');
    expect(save).toBeEnabled();
    fireEvent.change(unit, { target: { value: 'mmol/mol' } });
    expect(save).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Clear the current/ })
    );
    expect(save).toBeEnabled();
    fireEvent.change(unit, { target: { value: '%' } });
    expect(save).toBeEnabled();
    expect(
      screen.queryByRole('checkbox', { name: /Clear the current/ })
    ).toBeNull();
    fireEvent.change(unit, { target: { value: 'mmol/mol' } });
    expect(save).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Clear the current/ })
    );
    fireEvent.click(save);
    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    const body = first(api.updateLabResult.mock.calls)[1];
    expect(body).toMatchObject({ unit: 'mmol/mol', report_revision: 4 });
    expect(body).not.toHaveProperty('ranges');
  });

  it('clears only the imported lab without resubmitting a future date or qualifier', async () => {
    const linked = result({
      report_id: 'report',
      report_origin: 'imported',
      report_revision: 4,
      source: 'report',
      entry_date: '2999-06-10',
      value_numeric: 2,
      value_text: '<2',
      lab_name: 'Original',
    });
    api.listLabResults.mockResolvedValue([linked]);
    api.listLatestLabResults.mockResolvedValue([linked]);
    api.updateLabResult.mockResolvedValue(linked);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );
    fireEvent.change(screen.getByLabelText('Lab'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    const body = first(api.updateLabResult.mock.calls)[1];
    expect(body).toMatchObject({ lab_name: null, report_revision: 4 });
    expect(body).not.toHaveProperty('entry_date');
    expect(body).not.toHaveProperty('value_text');
  });

  it('keeps a stale edit open and refreshes the linked result before reopening', async () => {
    const linked = result({ report_id: 'report', report_revision: 1 });
    const corrected = { ...linked, report_revision: 2, value_numeric: 5.8 };
    api.listLabResults.mockResolvedValue([linked]);
    api.listLatestLabResults.mockResolvedValue([linked]);
    api.updateLabResult.mockRejectedValueOnce(
      new HttpApiError('Report changed', 409)
    );
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    const edit = async () =>
      fireEvent.click(
        first(await screen.findAllByRole('button', { name: 'Edit' }))
      );
    await edit();
    api.listLabResults.mockResolvedValue([corrected]);
    api.listLatestLabResults.mockResolvedValue([corrected]);
    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'My edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This report changed'
    );
    expect(screen.getByLabelText('Notes')).toHaveValue('My edit');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
      report_revision: 1,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await edit();
    expect(screen.getByLabelText('Result', { exact: true })).toHaveValue('5.8');
    api.updateLabResult.mockResolvedValueOnce(corrected);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.updateLabResult).toHaveBeenLastCalledWith(
        linked.id,
        expect.objectContaining({ report_revision: 2, value_numeric: 5.8 }),
        'u1'
      )
    );
  });

  it('lists the markers with their latest result and range status', async () => {
    renderPage();

    expect(await screen.findByText('HbA1c')).toBeInTheDocument();
    expect(screen.getByText('5.1 %')).toBeInTheDocument();
    expect(screen.getByText('In range')).toBeInTheDocument();
    // LDL 160 is over its own printed range of 99.
    expect(screen.getByText('160 mg/dL')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    // A custom marker with no result still appears.
    expect(screen.getByText('Homocysteine')).toBeInTheDocument();
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('shows an empty state with no markers or results', async () => {
    api.listLabMarkers.mockResolvedValue([]);
    api.listLatestLabResults.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText(/No lab results yet/)).toBeInTheDocument();
  });

  it('opens a marker with its history and reference range', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));

    await waitFor(() =>
      expect(api.listLabResults).toHaveBeenCalledWith(
        {
          markerKey: 'hba1c',
          limit: 5000,
        },
        'u1'
      )
    );
    expect(
      await screen.findByText('Reference range: 4 - 5.6 %')
    ).toBeInTheDocument();
    expect(screen.getByTestId('lab-marker-chart')).toBeInTheDocument();
    expect(screen.getByText('2026-03-01')).toBeInTheDocument();
  });

  it('charts a unitless custom marker against its own range without a missing-unit warning', async () => {
    const marker = customMarker({
      name: 'pH',
      unit: '',
      ref_range_low: 6,
      ref_range_high: 8,
    });
    const ph = result({
      marker_key: null,
      custom_marker_id: marker.id,
      unit: '',
      value_numeric: 7,
      ref_range_low: null,
      ref_range_high: null,
    });
    api.listLabMarkers.mockResolvedValue([marker]);
    api.listLatestLabResults.mockResolvedValue([ph]);
    api.listLabResults.mockResolvedValue([
      ph,
      { ...ph, id: 'r0', entry_date: '2026-03-01', value_numeric: 6.5 },
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /pH/ }));
    expect(
      await screen.findByText('Reference range: 6 - 8')
    ).toBeInTheDocument();
    expect(screen.getByTestId('lab-marker-chart')).toBeInTheDocument();
    expect(screen.queryByText('Unit missing')).toBeNull();
    expect(screen.queryByText(/not plotted/)).toBeNull();
  });

  it('recognizes marker-specific range units in By date', async () => {
    api.listAllLabResults.mockResolvedValue([
      result({
        marker_key: 'sodium',
        value_numeric: 140,
        unit: 'mEq/L',
        ranges: parseLabRanges('mmol/L', {
          good: '135-145',
          optimal: '',
          fair: '',
        }),
      }),
    ]);
    renderPage();
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'By date' }));
    fireEvent.click(screen.getByRole('tab', { name: 'By date' }));
    expect(
      await screen.findByRole('img', { name: '140 mEq/L · Good' })
    ).toBeInTheDocument();
  });

  it('keeps a qualified result in history without claiming there are no results', async () => {
    const bound = result({ value_text: '<', value_numeric: 5 });
    api.listLatestLabResults.mockResolvedValue([bound]);
    api.listLabResults.mockResolvedValue([bound]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    await screen.findByRole('button', { name: 'Delete result' });
    expect(screen.getAllByText('< 5 %').length).toBeGreaterThan(0);
    expect(screen.queryByText('No results yet')).toBeNull();
    expect(screen.queryByTestId('lab-marker-chart')).toBeNull();
    expect(screen.queryByText(/not plotted/)).toBeNull();
    expect(screen.queryByText(/Reference range:/)).toBeNull();
  });

  it('uses the latest exact value for chart units and reference even after a qualified result', async () => {
    const bound = result({ value_text: '<', value_numeric: 5 });
    api.listLatestLabResults.mockResolvedValue([bound]);
    api.listLabResults.mockResolvedValue([
      bound,
      result({
        id: 'older',
        entry_date: '2026-03-01',
        value_numeric: 34,
        unit: 'mmol/mol',
        ref_range_low: 20,
        ref_range_high: 42,
      }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    expect(await screen.findByText(/20 - 42 mmol\/mol/)).toBeInTheDocument();
    expect(screen.getByTestId('lab-marker-chart')).toBeInTheDocument();
    expect(screen.queryByText(/not plotted/)).toBeNull();
  });

  it('uses a known historical unit when the latest unit is missing', async () => {
    const missing = result({
      unit: '',
      ref_range_low: null,
      ref_range_high: null,
    });
    api.listLatestLabResults.mockResolvedValue([missing]);
    api.listLabResults.mockResolvedValue([
      missing,
      result({
        id: 'r0',
        entry_date: '2026-03-01',
        value_numeric: 34,
        unit: 'mmol/mol',
        ref_range_low: 20,
        ref_range_high: 42,
      }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    expect(
      await screen.findByText(/1 result with a missing or different unit/)
    ).toBeInTheDocument();
    expect(screen.getByText(/20 - 42 mmol\/mol/)).toBeInTheDocument();
    expect(screen.queryByText(/4 - 5.6 %/)).toBeNull();
  });

  it('leaves unqualified results in history without copying their range to another result', async () => {
    const missing = result({ unit: '', ref_range_low: 1, ref_range_high: 9 });
    api.listLatestLabResults.mockResolvedValue([missing]);
    api.listLabResults.mockResolvedValue([missing]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    expect(
      await screen.findByText(/1 result with a missing or different unit/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Reference range:/)).toBeNull();
    expect(screen.getByText('Unit missing')).toBeInTheDocument();
    expect(screen.queryByText('No results yet')).toBeNull();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Add lab result' }).at(-1)!
    );
    expect(screen.getByLabelText('Unit')).toHaveValue('');
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
  });

  it('deletes a result after confirming', async () => {
    api.deleteLabResult.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    const buttons = await screen.findAllByRole('button', {
      name: 'Delete result',
    });
    fireEvent.click(first(buttons));

    expect(screen.getByText('Delete this lab result?')).toBeInTheDocument();
    expect(api.deleteLabResult).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(api.deleteLabResult).toHaveBeenCalledTimes(1));
  });

  it('deletes a built-in marker by key and a custom one by id', async () => {
    api.deleteBuiltinMarkerResults.mockResolvedValue({ results: 2 });
    api.deleteLabMarker.mockResolvedValue(undefined);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Delete marker and all results',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(api.deleteBuiltinMarkerResults).toHaveBeenCalledWith('hba1c', 'u1')
    );

    fireEvent.click(
      await screen.findByRole('button', { name: /Homocysteine/ })
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Delete marker and all results',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(api.deleteLabMarker).toHaveBeenCalledWith(customMarker().id, 'u1')
    );
  });

  it('adds a result for a built-in marker, prefilled from its preset', async () => {
    api.listLatestLabResults.mockResolvedValue([]);
    api.listLabMarkers.mockResolvedValue([]);
    api.createLabResult.mockResolvedValue(result());
    renderPage();

    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'hba1c' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'HbA1c' }));

    expect(screen.getByLabelText('Unit')).toHaveValue('%');
    fireEvent.change(screen.getByLabelText('Result'), {
      target: { value: '5,2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.createLabResult.mock.calls)[0]).toMatchObject({
      marker_key: 'hba1c',
      value_numeric: 5.2,
      unit: '%',
      ref_range_low: 4,
      ref_range_high: 5.6,
      source: 'manual',
    });
  });

  it('rejects a future date and a reversed range without saving', async () => {
    api.listLatestLabResults.mockResolvedValue([]);
    api.listLabMarkers.mockResolvedValue([]);
    renderPage();

    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'hba1c' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'HbA1c' }));
    fireEvent.change(screen.getByLabelText('Result'), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('Low'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /low value not above/
    );

    fireEvent.change(screen.getByLabelText('Low'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Date of test'), {
      target: { value: '2999-01-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /cannot be in the future/
    );
    expect(api.createLabResult).not.toHaveBeenCalled();
  });

  it('deletes imported results after confirming', async () => {
    api.deleteLabImports.mockResolvedValue({
      reports: 1,
      results: 3,
      markers: 0,
    });
    renderPage();
    await screen.findByText('HbA1c');

    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'More actions' }),
      {
        button: 0,
        ctrlKey: false,
      }
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Delete imported results' })
    );
    expect(
      screen.getByText(/any results added to them later/)
    ).toHaveTextContent('Manual reports and standalone results are kept');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(api.deleteLabImports).toHaveBeenCalledWith('u1')
    );
  });

  it('shows the load error, not an empty chart, when a history fails', async () => {
    api.listLabResults.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your lab results.'
    );
    expect(screen.queryByText('No results yet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('lab-marker-chart')).not.toBeInTheDocument();
  });

  it('creates a new marker with its result in one request, and retries the same request', async () => {
    api.listLatestLabResults.mockResolvedValue([]);
    api.listLabMarkers.mockResolvedValue([]);
    api.createLabResult
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(result());
    renderPage();

    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'Zzz Marker' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add "Zzz Marker"/ }));
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(2));

    // The marker is named in the result request; there is no separate
    // marker request that could leave an empty marker behind.
    for (const [body] of api.createLabResult.mock.calls) {
      expect(body).toMatchObject({ custom_marker_name: 'Zzz Marker' });
      expect(body).not.toHaveProperty('custom_marker_id');
    }
  });

  it('warns across a blank unit without prefilling a unit or bounds', async () => {
    api.listLatestLabResults.mockResolvedValue([
      result({ unit: '', latest_numeric_unit: 'mmol/mol' }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    const buttons = await screen.findAllByRole('button', {
      name: 'Add lab result',
    });
    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    expect(screen.getByLabelText('Unit')).toHaveValue('');
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Unit'), { target: { value: '%' } });
    expect(screen.getByText(/Previous unit: mmol\/mol.*%/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'mmol/mol' },
    });
    expect(screen.queryByText(/Previous unit:/)).toBeNull();
  });

  it('drops preset bounds when the merged destination distinguishes the units', async () => {
    const customId = customMarker().id;
    api.listLabMarkerAliases.mockResolvedValue([
      {
        id: 'alias',
        alias_name: null,
        alias_marker_key: 'sodium',
        marker_key: null,
        custom_marker_id: customId,
        created_at: '2026-06-12T00:00:00Z',
      },
    ]);
    api.listLatestLabResults.mockResolvedValue([
      result({ marker_key: null, custom_marker_id: customId, unit: 'mmol/L' }),
    ]);
    api.createLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'Sodium' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sodium' }));
    expect(screen.getByLabelText('Low')).toHaveValue('135');
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'mEq/L' },
    });
    expect(
      await screen.findByText(/Previous unit: mmol\/L.*mEq\/L/)
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '140' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.createLabResult.mock.calls)[0]).toMatchObject({
      unit: 'mEq/L',
      ref_range_low: null,
      ref_range_high: null,
    });
  });

  it.each(['pending', 'failed', 'unmerged'])(
    'uses marker-specific unit equivalence only after resolving aliases (%s)',
    async (state) => {
      api.listLatestLabResults.mockResolvedValue([
        result({
          marker_key: 'sodium',
          unit: 'mmol/L',
          ref_range_low: 135,
          ref_range_high: 145,
        }),
      ]);
      if (state === 'pending') {
        api.listLabMarkerAliases.mockReturnValue(new Promise(() => {}));
      } else if (state === 'failed') {
        api.listLabMarkerAliases.mockRejectedValue(new Error('offline'));
      }
      api.createLabResult.mockResolvedValue(result());
      renderPage();
      fireEvent.click(
        first(await screen.findAllByRole('button', { name: 'Add lab result' }))
      );
      fireEvent.change(screen.getByLabelText('Search markers'), {
        target: { value: 'Sodium' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Sodium' }));
      fireEvent.change(screen.getByLabelText('Unit'), {
        target: { value: 'mEq/L' },
      });
      const resolved = state === 'unmerged';
      await waitFor(() =>
        expect(screen.getByLabelText('Low')).toHaveValue(resolved ? '135' : '')
      );
      const warning = /Previous unit: mmol\/L.*mEq\/L/;
      if (resolved) expect(screen.queryByText(warning)).toBeNull();
      else expect(await screen.findByText(warning)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
        target: { value: '140' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(1));
      expect(first(api.createLabResult.mock.calls)[0]).toMatchObject({
        unit: 'mEq/L',
        ref_range_low: resolved ? 135 : null,
        ref_range_high: resolved ? 145 : null,
      });
    }
  );

  it('warns against the destination history when a preset was merged', async () => {
    api.listLatestLabResults.mockResolvedValue([
      result({ marker_key: 'glucose', unit: 'mmol/L' }),
    ]);
    api.listLabMarkerAliases.mockResolvedValue([
      {
        id: 'alias',
        alias_name: null,
        alias_marker_key: 'fasting_glucose',
        marker_key: 'glucose',
        custom_marker_id: null,
        created_at: '2026-06-12T00:00:00Z',
      },
    ]);
    renderPage();
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'fasting glucose' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Fasting Glucose' }));
    expect(
      await screen.findByText(/Previous unit: mmol\/L.*mg\/dL/)
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'mmol/L' },
    });
    expect(screen.queryByText(/Previous unit:/)).toBeNull();
  });

  it.each([false, true])(
    'binds saved bounds on the first completed unit (switch again: %s)',
    async (changeAgain) => {
      const missing = result({
        unit: '',
        ref_range_low: 20,
        ref_range_high: 42,
        value_numeric: 34,
      });
      api.listLabResults.mockResolvedValue([missing]);
      api.listLatestLabResults.mockResolvedValue([missing]);
      api.updateLabResult.mockResolvedValue(missing);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
      fireEvent.click(
        first(await screen.findAllByRole('button', { name: 'Edit' }))
      );
      fireEvent.change(screen.getByLabelText('Unit'), {
        target: { value: 'm' },
      });
      fireEvent.change(screen.getByLabelText('Unit'), {
        target: { value: 'mmol/mol' },
      });
      expect(screen.getByLabelText('Low')).toHaveValue('20');
      expect(screen.getByLabelText('High')).toHaveValue('42');
      fireEvent.blur(screen.getByLabelText('Unit'));
      if (changeAgain) {
        fireEvent.change(screen.getByLabelText('Unit'), {
          target: { value: '%' },
        });
        expect(screen.getByLabelText('Low')).toHaveValue('');
        expect(screen.getByLabelText('High')).toHaveValue('');
      }
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
      expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
        unit: changeAgain ? '%' : 'mmol/mol',
        ref_range_low: changeAgain ? null : 20,
        ref_range_high: changeAgain ? null : 42,
      });
    }
  );

  it('drops the saved range when only the unit of a saved result is changed', async () => {
    api.updateLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );

    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'mmol/mol' },
    });
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
    expect(screen.getByText(/Previous unit: %.*mmol\/mol/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
      unit: 'mmol/mol',
      ref_range_low: null,
      ref_range_high: null,
    });
  });

  it('keeps an edited range when the unit changes too', async () => {
    api.updateLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );

    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'mmol/mol' },
    });
    fireEvent.change(screen.getByLabelText('Low'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('High'), {
      target: { value: '38' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
      unit: 'mmol/mol',
      ref_range_low: 20,
      ref_range_high: 38,
    });
  });

  it('shows a load error, not the empty state, when the markers fail to load', async () => {
    api.listLabMarkers.mockRejectedValue(new Error('boom'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your lab results.'
    );
    expect(screen.queryByText(/No lab results yet/)).not.toBeInTheDocument();
  });

  it('shows a load error when the latest results fail to load', async () => {
    api.listLatestLabResults.mockRejectedValue(new Error('boom'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your lab results.'
    );
    expect(screen.queryByText('Homocysteine')).not.toBeInTheDocument();
  });

  it('saves an untouched value and range of an edited result exactly', async () => {
    const precise = 5.123456789012346;
    api.listLabResults.mockResolvedValue([
      result({
        value_numeric: precise,
        ref_range_low: 3.900000000000001,
        ref_range_high: 5.600000000000001,
      }),
    ]);
    api.updateLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );

    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'fasting' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
      value_numeric: precise,
      ref_range_low: 3.900000000000001,
      ref_range_high: 5.600000000000001,
      notes: 'fasting',
    });
  });

  it('asks for a date instead of saving a result without one', async () => {
    api.listLatestLabResults.mockResolvedValue([]);
    api.listLabMarkers.mockResolvedValue([]);
    renderPage();

    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Add lab result' }))
    );
    fireEvent.change(screen.getByLabelText('Search markers'), {
      target: { value: 'hba1c' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'HbA1c' }));
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('Date of test'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter the date of the test.'
    );
    expect(api.createLabResult).not.toHaveBeenCalled();
  });

  it('preserves a numeric result’s text qualifier on a notes-only edit', async () => {
    const linked = result({
      report_id: 'report',
      value_numeric: 2,
      value_text: '<',
    });
    api.listLabResults.mockResolvedValue([linked]);
    api.listLatestLabResults.mockResolvedValue([linked]);
    api.updateLabResult.mockResolvedValue(linked);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );
    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'Repeat draw' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    const body = first(api.updateLabResult.mock.calls)[1];
    expect(body).toMatchObject({ value_numeric: 2, notes: 'Repeat draw' });
    expect(body).not.toHaveProperty('value_text');
    expect(body).not.toHaveProperty('report_revision');
  });

  it.each([
    { final: '5', clear: true },
    { final: '2', clear: false },
  ])(
    'updates a qualified number from 2 to 5 and finishes at $final',
    async ({ final, clear }) => {
      const linked = result({
        report_id: 'report',
        report_revision: 3,
        value_numeric: 2,
        value_text: '<',
      });
      api.listLabResults.mockResolvedValue([linked]);
      api.listLatestLabResults.mockResolvedValue([linked]);
      api.updateLabResult.mockResolvedValue(linked);
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
      fireEvent.click(
        first(await screen.findAllByRole('button', { name: 'Edit' }))
      );
      const field = screen.getByLabelText('Result', { exact: true });
      const editor = within(screen.getAllByRole('dialog').at(-1)!);
      expect(editor.getByText('<')).toBeVisible();
      fireEvent.change(field, { target: { value: '5' } });
      expect(editor.queryByText('<')).not.toBeInTheDocument();
      fireEvent.change(field, { target: { value: final } });
      if (clear) expect(editor.queryByText('<')).not.toBeInTheDocument();
      else expect(editor.getByText('<')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
      const body = first(api.updateLabResult.mock.calls)[1];
      expect(body).toMatchObject({
        value_numeric: Number(final),
        report_revision: 3,
      });
      if (clear) expect(body).toHaveProperty('value_text', null);
      else expect(body).not.toHaveProperty('value_text');
    }
  );

  it('edits the notes of a text-only result and keeps its text', async () => {
    api.listLabResults.mockResolvedValue([
      result({ value_numeric: null, value_text: 'Negative', unit: '' }),
    ]);
    api.updateLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );

    fireEvent.change(screen.getByLabelText('Notes'), {
      target: { value: 'checked twice' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    const body = first(api.updateLabResult.mock.calls)[1];
    expect(body).toMatchObject({ notes: 'checked twice' });
    expect(body).not.toHaveProperty('value_numeric');
  });

  it('clears the text of a text-only result when a number replaces it', async () => {
    api.listLabResults.mockResolvedValue([
      result({ value_numeric: null, value_text: 'Negative', unit: '' }),
    ]);
    api.updateLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Edit' }))
    );

    const editor = within(screen.getAllByRole('dialog').at(-1)!);
    expect(editor.getByText('Negative')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '0.2' },
    });
    expect(editor.queryByText('Negative')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.updateLabResult.mock.calls)[1]).toMatchObject({
      value_numeric: 0.2,
      value_text: null,
    });
  });

  it('prefills the unit and range when Add is opened from a marker', async () => {
    // A latest result that differs from the HbA1c preset (% with 4 - 5.6), so
    // the test fails if the dialog seeds from the preset instead.
    api.listLatestLabResults.mockResolvedValue([
      result({
        value_numeric: 36,
        unit: 'mmol/mol',
        ref_range_low: 20,
        ref_range_high: 42,
      }),
    ]);
    api.createLabResult.mockResolvedValue(result());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    // The marker view's own Add button (the page header has one too).
    const addButtons = await screen.findAllByRole('button', {
      name: 'Add lab result',
    });
    fireEvent.click(addButtons[addButtons.length - 1] as HTMLElement);

    expect(screen.getByLabelText('Unit')).toHaveValue('mmol/mol');
    expect(screen.getByLabelText('Low')).toHaveValue('20');
    expect(screen.getByLabelText('High')).toHaveValue('42');
    fireEvent.change(screen.getByLabelText('Result', { exact: true }), {
      target: { value: '34' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.createLabResult).toHaveBeenCalledTimes(1));
    expect(first(api.createLabResult.mock.calls)[0]).toMatchObject({
      marker_key: 'hba1c',
      value_numeric: 34,
      unit: 'mmol/mol',
      ref_range_low: 20,
      ref_range_high: 42,
    });
  });
});

describe('grouped lab reports', () => {
  const id = '97c0b6ec-3a33-4384-bf39-a550e2c2a783';
  const report = {
    id,
    user_id: 'u1',
    revision: 3,
    origin: 'manual' as const,
    lab_name: 'Test Lab',
    collected_on: '2026-02-01',
    collected_time: '09:30',
    created_at: '2026-02-02T10:00:00.000Z',
  };
  const detail = {
    report,
    results: [
      result({
        id: '97c0b6ec-3a33-4384-bf39-a550e2c2a784',
        report_id: id,
        lab_name: report.lab_name,
        entry_date: report.collected_on,
        collected_time: report.collected_time,
      }),
    ],
  };
  const button = (name: string) => screen.getByRole('button', { name });
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  beforeEach(() => {
    api.listLabReports.mockResolvedValue([
      { ...report, result_count: 1, marker_ids: ['hba1c'] },
    ]);
    api.getLabReport.mockResolvedValue(detail);
    api.checkLabDuplicate.mockResolvedValue({ duplicate: false });
    api.saveLabReport.mockResolvedValue(detail);
  });
  const previewFile = async (content: string) => {
    api.lookupLabAliases.mockResolvedValue([]);
    api.checkLabDuplicate.mockResolvedValue({ duplicate: false });
    renderPage();
    await screen.findByRole('tab', { name: 'By report' });
    fireEvent.pointerDown(button('Import data'), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'From CSV' }));
    const file = {
      text: async () => content,
      size: 300,
    };
    fireEvent.change(await screen.findByLabelText('Lab CSV file'), {
      target: { files: [file] },
    });
    await screen.findByText(/Column mapping/);
  };
  const upload = async (rows: string) => {
    await previewFile(
      'Measurement,Unit,Optimal Range,Good Range,Fair Range,actual value\n' +
        rows
    );
    await waitFor(() => expect(button('Check measurements')).toBeEnabled());
    fireEvent.click(button('Check measurements'));
    await screen.findByLabelText('Collection date');
    change('Collection date', '2026-06-12');
  };

  it.each(['markers', 'latest'] as const)(
    'lets a user cancel a failed CSV %s refresh and retry without losing the page',
    async (resource) => {
      await previewFile(
        'Measurement,Unit,Optimal Range,Good Range,Fair Range,actual value\nHbA1c,%,,,,5'
      );
      const list =
        resource === 'markers' ? api.listLabMarkers : api.listLatestLabResults;
      list.mockRejectedValueOnce(new Error('offline'));
      fireEvent.click(button('Check measurements'));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Could not load saved/
      );
      fireEvent.click(button('Cancel'));
      expect(
        await screen.findByRole('button', { name: /HbA1c/ })
      ).toBeVisible();
      expect(button('Add lab result')).toBeEnabled();
      fireEvent.pointerDown(button('Import data'), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(
        await screen.findByRole('menuitem', { name: 'From CSV' })
      );
      expect(await screen.findByLabelText('Lab CSV file')).toBeInTheDocument();
    }
  );

  it('does not auto-select a built-in name removed since the page was loaded', async () => {
    api.listLabMarkerNames.mockResolvedValueOnce([
      {
        marker_key: 'hdl',
        display_name: 'Panel X',
        updated_at: '2026-06-12T00:00:00Z',
      },
    ]);
    await upload('Panel X,mg/dL,,,,61');
    expect(screen.getByLabelText('Search markers')).toHaveValue('Panel X');
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
  });

  it('refreshes custom markers before matching an ambiguous CSV name', async () => {
    api.listLabMarkers
      .mockResolvedValueOnce([])
      .mockResolvedValue([customMarker({ name: 'HbA1c' })]);
    await upload('HbA1c,%,,,,5');
    expect(screen.getByText(/Several markers match/)).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'HbA1c Custom' })
    ).toBeVisible();
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
  });

  it('uses the preset unit warning when the latest result has no comparison unit', async () => {
    api.listLatestLabResults.mockResolvedValue([
      result({
        value_text: 'Negative',
        value_numeric: null,
        unit: '',
        latest_numeric_unit: null,
      }),
    ]);
    await upload('HbA1c,mmol/mol,,,,34');
    expect(screen.getByText(/This marker usually uses %/)).toBeInTheDocument();
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.getByText(/This marker usually uses %/)).toBeInTheDocument();
    expect(screen.queryByText(/Previous unit/)).toBeNull();
  });

  it('preserves printed ranges while a missing CSV unit is corrected', async () => {
    await upload('HDL Cholesterol,,80-100,60-100,40-100,62');
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
    change('Unit', 'mg');
    change('Unit', 'mg/dL');
    expect(screen.getByLabelText('Good')).toHaveValue('60-100');
    fireEvent.blur(screen.getByLabelText('Unit'));
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(api.checkLabDuplicate.mock.calls[0]?.[1].results[0]).toMatchObject({
      unit: 'mg/dL',
      ranges: { unit: 'mg/dL', good: { low: 60, high: 100 } },
    });
  });

  it('reopens the included CSV row when a preceding skipped row changes the server position', async () => {
    api.saveLabReport.mockRejectedValueOnce(
      new HttpApiError('Gone', 400, 'LAB_MARKER_UNAVAILABLE', { position: 0 })
    );
    await upload('Skip me,mg/dL,,,,1\nHDL Cholesterol,mg/dL,,,,61');
    fireEvent.click(screen.getAllByRole('button', { name: 'Skip row' })[0]!);
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        /Measurement 2 uses a marker that is no longer available/
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Search markers')).toBeInTheDocument();
    expect(button('Undo skip')).toBeInTheDocument();
  });

  it('shows one previous-unit warning through CSV review and saves the printed scale', async () => {
    await upload('HbA1c,mmol/mol,20-35,18-40,15-42,34');
    const notice = /Previous unit: %.*mmol\/mol/;
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(screen.queryByText(/This marker usually uses/)).toBeNull();
    fireEvent.click(button('Review report'));
    const save = await screen.findByRole('button', { name: 'Save' });
    expect(screen.getByText(notice)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results[0]).toMatchObject({
      unit: 'mmol/mol',
      value_numeric: 34,
      ranges: { unit: 'mmol/mol' },
    });
  });

  it('requires confirmation before lookup and only copies the timestamp on request', async () => {
    await previewFile(
      [
        ',,,,,"Jun 12, 2026, 8:45 AM PDT"',
        '"Exported: Jun 13, 2026",Unit,Optimal,Good,Fair,Panel',
        'Group A,,,,,',
        'HDL Cholesterol,mg/dL,80-100,60-100,40-100,62',
      ].join('\n')
    );
    expect(screen.getByRole('combobox', { name: 'Header row' })).toHaveValue(
      '2'
    );
    expect(button('Check measurements')).toBeDisabled();
    const timestamp = screen.getByLabelText(/as the local collection date/);
    expect(timestamp).not.toBeChecked();
    expect(api.lookupLabAliases).not.toHaveBeenCalled();
    const confirm = screen.getByLabelText(/I checked the header/);
    fireEvent.click(confirm);
    expect(button('Check measurements')).toBeEnabled();
    const sections = screen.getByLabelText(/name-only rows as section/);
    fireEvent.click(sections);
    expect(screen.getByText(/Found 2 rows/)).toBeInTheDocument();
    expect(confirm).not.toBeChecked();
    fireEvent.click(sections);
    fireEvent.click(timestamp);
    fireEvent.click(confirm);
    fireEvent.click(button('Check measurements'));
    expect(await screen.findByLabelText('Collection date')).toHaveValue(
      '2026-06-12'
    );
    expect(document.querySelector('input[type=time]')).toHaveValue('08:45');
    expect(screen.getByText('Group A')).toBeInTheDocument();
    expect(screen.getByText('CSV row 4')).toBeInTheDocument();
    expect(api.lookupLabAliases).toHaveBeenCalledWith('u1', [
      'HDL Cholesterol',
    ]);
    expect(api.saveLabReport).not.toHaveBeenCalled();
  });
  it('requires an explicit, unique result column and clears stale confirmations', async () => {
    await previewFile(
      'Test,Units,Optimal,Good,Fair,Value,Value\nHbA1c,%,,,,5.1,5.3'
    );
    const value = screen.getByRole('combobox', { name: 'Actual value' });
    expect(value).toHaveValue('-1');
    expect(button('Check measurements')).toBeDisabled();
    fireEvent.change(value, { target: { value: '1' } });
    expect(button('Check measurements')).toBeDisabled();
    fireEvent.change(value, { target: { value: '5' } });
    fireEvent.click(screen.getByLabelText(/I checked the header/));
    fireEvent.change(value, { target: { value: '6' } });
    expect(button('Check measurements')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I checked the header/));
    fireEvent.click(button('Check measurements'));
    expect(await screen.findByLabelText('Result')).toHaveValue('5.3');
  });

  it('corrects a spacing suggestion, skips a broken row and rechecks before saving', async () => {
    await upload(
      'Lipoprotein (a),mg/dL,-,0 - 30,0 - 50,172.2\nUnmapped,%,,,,abc'
    );
    expect(api.lookupLabAliases).toHaveBeenCalledWith('u1', [
      'Lipoprotein (a)',
      'Unmapped',
    ]);
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Use Lipoprotein/ }));
    fireEvent.click(
      screen.getByLabelText('Remember this match for future imports')
    );
    fireEvent.click(screen.getAllByText('Skip row')[1]!);
    fireEvent.click(button('Undo skip'));
    fireEvent.click(screen.getAllByText('Skip row')[1]!);
    api.checkLabDuplicate.mockResolvedValueOnce({ duplicate: true });
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save anyway' });
    expect(api.saveLabReport).not.toHaveBeenCalled();
    expect(
      api.checkLabDuplicate.mock.calls[0]?.[1].results[0]
    ).not.toHaveProperty('mapping');
    fireEvent.click(button('Back'));
    fireEvent.change(document.querySelector('input[type=time]')!, {
      target: { value: '09:45' },
    });
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.checkLabDuplicate).toHaveBeenCalledTimes(2);
    expect(api.saveLabReport.mock.calls[0]?.[0]).toMatchObject({
      csv: true,
      body: {
        collected_time: '09:45',
        results: [
          {
            marker_key: 'lipoprotein_a',
            value_numeric: 172.2,
            unit: 'mg/dL',
            ranges: { optimal: null, good: { high: 30 } },
            mapping: { source_name: 'Lipoprotein (a)', action: 'remember' },
          },
        ],
      },
    });
  });

  it('keeps the CSV fields while overriding an exact match twice and correcting invalid data', async () => {
    await upload('HDL Cholesterol,mg/dL,80 - 105,60 - 100,40 - 100,abc');
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
    change('Result', '62');
    fireEvent.click(button('Change'));
    change('Search markers', 'Ferritin');
    fireEvent.click(button('Ferritin'));
    fireEvent.click(button('Change'));
    change('Search markers', 'LDL Cholesterol');
    fireEvent.click(button('LDL Cholesterol'));
    expect(screen.getByLabelText('Optimal')).toHaveValue('80 - 105');
    expect(screen.getByLabelText('Unit')).toHaveValue('mg/dL');
    change('Optimal', '80 - 100');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results).toMatchObject([
      {
        marker_key: 'ldl',
        value_numeric: 62,
        ranges: { optimal: { high: 100 } },
      },
    ]);
  });

  it('offers both built-in and custom matches even when parenthesis spacing differs', async () => {
    api.listLabMarkers.mockResolvedValue([
      customMarker({ name: 'Lipoprotein (a)' }),
    ]);
    await upload('Lipoprotein (a),mg/dL,,,,172.2');
    expect(button('Use Lipoprotein (a) Custom')).toBeInTheDocument();
    fireEvent.click(button('Use Lipoprotein(a) Built-in'));
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(api.checkLabDuplicate.mock.calls[0]?.[1].results).toMatchObject([
      { marker_key: 'lipoprotein_a' },
    ]);
  });
  it('requires disambiguation of newly ambiguous numbers in automatic mode', async () => {
    await upload('HDL Cholesterol,mg/dL,,,,"1,234*"');
    change('Result', '1,234');
    expect(screen.getByText(/Use an unambiguous number/)).toBeInTheDocument();
    change('Result', '1234');
    change('Good', '0 - 1,234');
    fireEvent.click(button('Review report'));
    expect(api.checkLabDuplicate).not.toHaveBeenCalled();
    change('Good', '0 - 1234');
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(api.checkLabDuplicate.mock.calls[0]?.[1].results).toMatchObject([
      { value_numeric: 1234, ranges: { good: { high: 1234 } } },
    ]);
  });

  it('requires a choice on ambiguous names and does not persist cancelled changes', async () => {
    api.listLabMarkers.mockResolvedValue([customMarker({ name: 'HbA1c' })]);
    await upload('HbA1c,%,,,,5.1');
    expect(screen.getByText(/Several markers match/)).toBeInTheDocument();
    fireEvent.click(button('Skip row'));
    expect(button('Review report')).toBeDisabled();
    fireEvent.click(button('Undo skip'));
    fireEvent.click(button('HbA1c Custom'));
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(api.checkLabDuplicate.mock.calls[0]?.[1].results).toMatchObject([
      { custom_marker_id: customMarker().id },
    ]);
    fireEvent.click(button('Back'));
    fireEvent.click(button('Cancel'));
    expect(api.saveLabReport).not.toHaveBeenCalled();
  });
  const open = async () => {
    renderPage();
    await screen.findByRole('tab', { name: 'By report' });
    fireEvent.click(button('Add lab result'));
    fireEvent.click(button('HbA1c'));
    change('Collection date', '2026-02-01');
    fireEvent.change(document.querySelector('input[type=time]')!, {
      target: { value: '09:30' },
    });
    change('Lab', 'Test Lab');
    change('Result', '5.3');
  };
  it.each([
    ['By marker', 'imported'],
    ['By date', 'csv'],
  ] as const)(
    'keeps per-result corrections available in %s for a linked %s report',
    async (view, origin) => {
      const corrected = {
        ...detail.results[0]!,
        report_origin: origin,
        source: 'report' as const,
        report_revision: 3,
        lab_name: 'Other Lab',
      };
      api.listLabReports.mockResolvedValue([
        { ...report, origin, result_count: 2, marker_ids: ['hba1c', 'hdl'] },
      ]);
      api.listLabResults.mockResolvedValue([corrected]);
      api.listAllLabResults.mockResolvedValue([corrected]);
      api.listLatestLabResults.mockResolvedValue([corrected]);
      api.updateLabResult.mockResolvedValue(corrected);
      renderPage();
      await screen.findByRole('tab', { name: 'By report' });
      if (view === 'By marker')
        fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
      else fireEvent.mouseDown(screen.getByRole('tab', { name: 'By date' }));
      expect(
        await screen.findByRole('button', { name: 'Open report' })
      ).toBeVisible();
      fireEvent.click(button('Edit'));
      change('Lab', report.lab_name);
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.updateLabResult).toHaveBeenCalledTimes(1));
      const [rowId, payload] = first(api.updateLabResult.mock.calls);
      expect(rowId).toBe(corrected.id);
      expect(payload).toMatchObject({
        report_revision: 3,
        lab_name: report.lab_name,
      });
      expect(payload).not.toHaveProperty('entry_date');
      expect(api.saveLabReport).not.toHaveBeenCalled();
    }
  );

  it('only opens the shared editor for a manual result even with a report source', async () => {
    const manual = {
      ...detail.results[0]!,
      report_origin: 'manual' as const,
      source: 'report' as const,
    };
    api.listLabResults.mockResolvedValue([manual]);
    api.listLatestLabResults.mockResolvedValue([manual]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    expect(
      await screen.findByRole('button', { name: 'Open report' })
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('checks new manual reports and allows an explicit repeat', async () => {
    await open();
    api.checkLabDuplicate.mockResolvedValueOnce({ duplicate: true });
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save anyway' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0]).not.toHaveProperty('csv');
  });
  it('can forget a saved choice and retry only the confirmed snapshot', async () => {
    api.lookupLabAliases.mockResolvedValueOnce([
      {
        marker_key: 'hdl',
        custom_marker_id: null,
        source_name: 'X',
        normalized_name: 'x',
      },
    ]);
    api.saveLabReport.mockRejectedValueOnce(new Error('lost response'));
    await upload('X,mg/dL,,,,61');
    expect(screen.getByText('Previously chosen')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Forget the previous match'));
    fireEvent.click(button('Skip row'));
    fireEvent.click(button('Undo skip'));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
    const [first, second] = api.saveLabReport.mock.calls;
    expect(first).toEqual(second);
    expect(first?.[0].body.results).toMatchObject([
      { marker_key: 'hdl', mapping: { source_name: 'X', action: 'forget' } },
    ]);
  });

  it('warns at entry and review but preserves the entered value and unit on save', async () => {
    await open();
    const notice = /Previous unit: %.*mmol\/mol/;
    expect(screen.queryByText(notice)).toBeNull();
    change('Unit', 'mmol/mol');
    expect(screen.getByText(notice)).toBeInTheDocument();
    change('Unit', '%');
    expect(screen.queryByText(notice)).toBeNull();
    change('Unit', 'mmol/mol');
    change('Result', '34');
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.getByText(notice)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results[0]).toMatchObject({
      unit: 'mmol/mol',
      value_numeric: 34,
    });
  });
  it('clears both copied bounds before entering one new bound on a different scale', async () => {
    await open();
    fireEvent.click(button('Use previous reference 4 - 5.6 %'));
    change('Unit', 'mmol/mol');
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
    change('Low', '25');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results[0]).toMatchObject({
      ref_range_low: 25,
      ref_range_high: null,
    });
  });
  it('only copies a previous reference on request for the same unit', async () => {
    await open();
    expect(screen.getByLabelText('Low')).toHaveValue('');
    change('Unit', 'mmol/mol');
    expect(screen.queryByText(/Use previous reference/)).toBeNull();
    change('Unit', '%');
    fireEvent.click(button('Use previous reference 4 - 5.6 %'));
    expect(screen.getByLabelText('High')).toHaveValue('5.6');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results[0]).toMatchObject({
      ref_range_low: 4,
      ref_range_high: 5.6,
    });
  });
  it('reviews one header with numeric and custom text results, and retries only the submitted snapshot', async () => {
    api.saveLabReport.mockRejectedValueOnce(new Error('Lost response'));
    await open();
    fireEvent.click(button('Add another measurement'));
    change('Search markers', 'Screening test');
    fireEvent.click(button('Add "Screening test" as a new marker'));
    fireEvent.click(screen.getAllByLabelText('Text result')[1]!);
    fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
      target: { value: 'Negative' },
    });
    fireEvent.click(button('Review report'));
    await screen.findByRole('button', { name: 'Save' });
    expect(api.saveLabReport).not.toHaveBeenCalled();
    expect(
      screen.getByText('Test Lab · 2026-02-01 · 09:30')
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
    const [firstCall, second] = api.saveLabReport.mock.calls;
    expect(firstCall?.[0]).toEqual(second?.[0]);
    expect(firstCall?.[0].body).toMatchObject({
      client_request_id: expect.any(String),
      entry_date: '2026-02-01',
      collected_time: '09:30',
      lab_name: 'Test Lab',
      results: [
        { marker_key: 'hba1c', value_numeric: 5.3 },
        { custom_marker_name: 'Screening test', value_text: 'Negative' },
      ],
    });
    expect(api.createLabResult).not.toHaveBeenCalled();
  });
  it('requires an explicit choice to keep duplicates and resets that choice after editing', async () => {
    await open();
    fireEvent.click(button('Add another measurement'));
    fireEvent.click(button('HbA1c'));
    fireEvent.click(button('Review report'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Correct or remove'
    );
    fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
      target: { value: '6.1' },
    });
    fireEvent.click(button('Review report'));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(await screen.findByLabelText(/I know what/));
    expect(button('Save')).toBeEnabled();
    fireEvent.click(button('Back'));
    fireEvent.click(button('Review report'));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(await screen.findByLabelText(/I know what/));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
  });
  it.each([
    { action: 'change', edits: ['5'], value: 5, qualifier: null },
    { action: 'undo', edits: ['5', '2.0'], value: 2, qualifier: '<' },
    { action: 'notes only', edits: [], value: 2, qualifier: '<' },
  ])(
    'keeps a report qualifier only with the original number ($action)',
    async ({ edits, value, qualifier }) => {
      api.getLabReport.mockResolvedValueOnce({
        ...detail,
        results: [{ ...detail.results[0]!, value_numeric: 2, value_text: '<' }],
      });
      renderPage();
      fireEvent.mouseDown(
        await screen.findByRole('tab', { name: 'By report' })
      );
      fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Edit report' })
      );
      expect(screen.getByText('<')).toBeInTheDocument();
      for (const edit of edits) change('Result', edit);
      change('Notes', 'Reviewed');
      if (qualifier) expect(screen.getByText(qualifier)).toBeInTheDocument();
      else expect(screen.queryByText('<')).toBeNull();
      fireEvent.click(button('Review report'));
      expect(screen.getByText(qualifier ? '< 2 %' : '5 %')).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
      expect(
        api.saveLabReport.mock.calls[0]?.[0].body.results[0]
      ).toMatchObject({
        value_numeric: value,
        value_text: qualifier,
        notes: 'Reviewed',
      });
    }
  );
  it.each(['HbA1c', 'Homocysteine'])(
    'keeps the entered scale when choosing %s again or correcting the marker',
    async (name) => {
      await open();
      change('Result', '34');
      change('Unit', 'mmol/mol');
      change('Low', '20');
      change('High', '42');
      fireEvent.click(button('Change'));
      change('Search markers', name);
      fireEvent.click(button(name === 'HbA1c' ? name : name + ' Custom'));
      expect(screen.getByLabelText('Unit')).toHaveValue('mmol/mol');
      const same = name === 'HbA1c';
      expect(screen.getByLabelText('Low')).toHaveValue(same ? '20' : '');
      expect(screen.getByLabelText('High')).toHaveValue(same ? '42' : '');
      fireEvent.click(button('Review report'));
      expect(await screen.findByText('34 mmol/mol')).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
      expect(
        api.saveLabReport.mock.calls[0]?.[0].body.results[0]
      ).toMatchObject({
        unit: 'mmol/mol',
        value_numeric: 34,
        ref_range_low: same ? 20 : null,
        ref_range_high: same ? 42 : null,
      });
    }
  );

  it.each([false, true])(
    'only replaces an untouched default unit on an empty row (typed %s)',
    async (typed) => {
      await open();
      change('Result', '');
      if (typed) change('Unit', '% ');
      fireEvent.click(button('Change'));
      change('Search markers', 'Homocysteine');
      fireEvent.click(button('Homocysteine Custom'));
      expect(screen.getByLabelText('Unit')).toHaveValue(
        typed ? '% ' : 'umol/L'
      );
    }
  );

  const openForSave = async (editing: boolean) => {
    if (editing) {
      renderPage();
      fireEvent.mouseDown(
        await screen.findByRole('tab', { name: 'By report' })
      );
      fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Edit report' })
      );
    } else await open();
  };

  it.each([false, true])(
    'recovers a missing marker after a lost response without losing other edits (editing %s)',
    async (editing) => {
      await openForSave(editing);
      change('Notes', 'retain these notes');
      fireEvent.click(button('Add another measurement'));
      change('Search markers', 'Homocysteine');
      fireEvent.click(button('Homocysteine Custom'));
      fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
        target: { value: '17' },
      });
      fireEvent.click(button('Review report'));
      api.listLabMarkers.mockResolvedValue([]);
      api.saveLabReport
        .mockRejectedValueOnce(new Error('Lost response'))
        .mockRejectedValueOnce(
          new HttpApiError(
            'Invalid request body',
            400,
            'LAB_MARKER_UNAVAILABLE',
            { position: 1 }
          )
        );
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await screen.findByText(
        /Measurement 2 uses a marker that is no longer available/
      );
      expect(api.saveLabReport.mock.calls[1]).toEqual(
        api.saveLabReport.mock.calls[0]
      );
      expect(screen.getAllByLabelText('Notes')[0]).toHaveValue(
        'retain these notes'
      );
      change('Search markers', 'Panel C');
      fireEvent.click(button('Add "Panel C" as a new marker'));
      fireEvent.click(button('Review report'));
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(3));
      const corrected = api.saveLabReport.mock.calls[2]![0];
      expect(corrected.body.results).toMatchObject([
        { notes: 'retain these notes' },
        { custom_marker_name: 'Panel C', value_numeric: 17 },
      ]);
      if (editing)
        expect(corrected).toMatchObject({ id, body: { revision: 3 } });
      else {
        const first = api.saveLabReport.mock.calls[0]![0].body;
        expect(corrected.body).toHaveProperty('client_request_id');
        if ('client_request_id' in first)
          expect(corrected.body).not.toHaveProperty(
            'client_request_id',
            first.client_request_id
          );
      }
    }
  );

  it('keeps the request locked when a retry returns a generic validation error', async () => {
    await open();
    api.saveLabReport
      .mockRejectedValueOnce(new Error('Lost response'))
      .mockRejectedValueOnce(new HttpApiError('Invalid request body', 400));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button('Retry')).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Save could not be confirmed'
    );
  });

  it.each([false, true])(
    'allows remapping a reserved name without losing other rows (editing %s)',
    async (editing) => {
      await openForSave(editing);
      change('Notes', 'keep me');
      fireEvent.click(button('Add another measurement'));
      change('Search markers', 'Panel A');
      fireEvent.click(button('Add "Panel A" as a new marker'));
      fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
        target: { value: '17' },
      });
      api.saveLabReport.mockRejectedValueOnce(
        new HttpApiError('Reserved', 400, 'LAB_MARKER_NAME_TAKEN', {
          position: 1,
        })
      );
      fireEvent.click(button('Review report'));
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Measurement 2 uses a name reserved'
      );
      expect(screen.getAllByLabelText('Notes')[0]).toHaveValue('keep me');
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Change' }).at(-1)!
      );
      change('Search markers', 'Homocysteine');
      fireEvent.click(button('Homocysteine Custom'));
      fireEvent.click(button('Review report'));
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
      expect(api.saveLabReport.mock.calls[1]?.[0].body.results).toMatchObject([
        { notes: 'keep me' },
        { custom_marker_id: customMarker().id, value_numeric: 17 },
      ]);
    }
  );

  it('keeps a rejected first create editable after a legacy marker conflict', async () => {
    await open();
    change('Notes', 'preserve draft');
    fireEvent.click(button('Add another measurement'));
    change('Search markers', 'Panel A');
    fireEvent.click(button('Add "Panel A" as a new marker'));
    fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
      target: { value: '17' },
    });
    api.saveLabReport.mockRejectedValueOnce(new HttpApiError('Conflict', 409));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check for a marker name'
    );
    expect(screen.getAllByLabelText('Notes')[0]).toHaveValue('preserve draft');
    expect(screen.getAllByLabelText('Result')[1]).toHaveValue('17');
    fireEvent.click(screen.getAllByRole('button', { name: 'Change' }).at(-1)!);
    change('Search markers', 'Homocysteine');
    fireEvent.click(button('Homocysteine Custom'));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
    expect(api.saveLabReport.mock.calls[1]?.[0].body.results[1]).toMatchObject({
      custom_marker_id: customMarker().id,
      value_numeric: 17,
    });
  });

  it('allows correction after a retry returns a definitive marker rejection', async () => {
    await open();
    fireEvent.click(button('Add another measurement'));
    change('Search markers', 'Panel A');
    fireEvent.click(button('Add "Panel A" as a new marker'));
    fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
      target: { value: '17' },
    });
    api.saveLabReport
      .mockRejectedValueOnce(new Error('Lost response'))
      .mockRejectedValueOnce(
        new HttpApiError('Reserved', 400, 'LAB_MARKER_NAME_TAKEN', {
          position: 1,
        })
      );
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText(/Measurement 2 uses a name reserved/);
    expect(toast).not.toHaveBeenCalled();
    expect(api.saveLabReport.mock.calls[1]).toEqual(
      api.saveLabReport.mock.calls[0]
    );
    expect(screen.getAllByLabelText('Result')[1]).toHaveValue('17');
    fireEvent.click(screen.getAllByRole('button', { name: 'Change' }).at(-1)!);
    change('Search markers', 'Homocysteine');
    fireEvent.click(button('Homocysteine Custom'));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(3));
    const keys = api.saveLabReport.mock.calls.map(([{ body }]) =>
      'client_request_id' in body ? body.client_request_id : undefined
    );
    expect(keys[0]).toBeTruthy();
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('keeps a 409 locked after an uncertain create', async () => {
    await open();
    api.saveLabReport
      .mockRejectedValueOnce(new Error('Lost response'))
      .mockRejectedValueOnce(new HttpApiError('Conflict', 409));
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText(/previous save could not be verified/);
    expect(button('Retry')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(api.saveLabReport.mock.calls[1]).toEqual(
      api.saveLabReport.mock.calls[0]
    );
  });

  it('reopens the renamed row after a first-save collision and requires confirmation by ID', async () => {
    await open();
    fireEvent.click(button('Add another measurement'));
    change('Search markers', 'Homocysteine');
    fireEvent.click(button('Homocysteine Custom'));
    fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
      target: { value: '1' },
    });
    fireEvent.click(button('Add another measurement'));
    change('Search markers', 'Panel B');
    fireEvent.click(button('Add "Panel B" as a new marker'));
    fireEvent.change(screen.getAllByLabelText('Result')[2]!, {
      target: { value: '17' },
    });
    fireEvent.click(button('Review report'));
    api.listLabMarkers.mockResolvedValue([customMarker({ name: 'Panel B' })]);
    api.saveLabReport.mockRejectedValueOnce(
      new HttpApiError('Changed', 400, 'LAB_MARKER_CHANGED', { position: 2 })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check the marker for measurement 3'
    );
    change('Search markers', 'Panel B');
    fireEvent.click(await screen.findByRole('button', { name: 'Panel B' }));
    fireEvent.click(button('Review report'));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(await screen.findByLabelText(/I know what/));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
    const id = customMarker().id;
    expect(
      api.saveLabReport.mock.calls[1]?.[0].body.results.slice(1)
    ).toMatchObject([
      { custom_marker_id: id, value_numeric: 1 },
      { custom_marker_id: id, value_numeric: 17 },
    ]);
  });

  it.each([false, true])(
    'requires confirmation of the current duplicate rows before retrying an unchanged request (previously confirmed %s)',
    async (previouslyConfirmed) => {
      await open();
      const count = previouslyConfirmed ? 2 : 1;
      for (let i = 1; i <= count; i++) {
        fireEvent.click(button('Add another measurement'));
        change('Search markers', 'Homocysteine');
        fireEvent.click(button('Homocysteine Custom'));
        fireEvent.change(screen.getAllByLabelText('Result')[i]!, {
          target: { value: String(i) },
        });
      }
      fireEvent.click(button('Add another measurement'));
      change('Search markers', 'Panel B');
      fireEvent.click(button('Add "Panel B" as a new marker'));
      fireEvent.change(screen.getAllByLabelText('Result')[count + 1]!, {
        target: { value: '17' },
      });
      fireEvent.click(button('Review report'));
      if (previouslyConfirmed)
        fireEvent.click(await screen.findByLabelText(/I know what/));
      api.listLabMarkers.mockResolvedValue([customMarker({ name: 'Panel B' })]);
      api.saveLabReport.mockRejectedValueOnce(new Error('Network error'));
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      expect(
        await screen.findByRole('button', { name: 'Retry' })
      ).toBeDisabled();
      const confirm = screen.getByLabelText(/I know what/);
      expect(confirm).not.toBeChecked();
      expect(confirm).toBeEnabled();
      fireEvent.click(confirm);
      fireEvent.click(button('Retry'));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(2));
      expect(api.saveLabReport.mock.calls[1]).toEqual(
        api.saveLabReport.mock.calls[0]
      );
    }
  );

  it.each(['failed', 'outdated'])(
    'requires a complete marker catalog and checks repeated custom measurements after retry (%s)',
    async (catalog) => {
      const custom = customMarker();
      api.getLabReport.mockResolvedValueOnce({
        ...detail,
        results: [
          {
            ...detail.results[0]!,
            marker_key: null,
            custom_marker_id: custom.id,
          },
        ],
      });
      let fail!: (reason: Error) => void;
      if (catalog === 'outdated') api.listLabMarkers.mockResolvedValueOnce([]);
      else
        api.listLabMarkers.mockReturnValueOnce(
          new Promise((_, reject) => {
            fail = reject;
          })
        );
      renderPage();
      fireEvent.mouseDown(
        await screen.findByRole('tab', { name: 'By report' })
      );
      fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
      expect(
        await screen.findByRole('button', { name: 'Edit report' })
      ).toBeDisabled();
      if (catalog === 'failed') fail(new Error('offline'));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(button('Edit report')).toBeEnabled());
      fireEvent.click(button('Edit report'));
      fireEvent.click(button('Add another measurement'));
      change('Search markers', custom.name);
      fireEvent.click(button(custom.name + ' Custom'));
      fireEvent.change(screen.getAllByLabelText('Result')[1]!, {
        target: { value: '17' },
      });
      fireEvent.click(button('Review report'));
      expect(
        await screen.findByRole('button', { name: 'Save' })
      ).toBeDisabled();
      fireEvent.click(await screen.findByLabelText(/I know what/));
      expect(button('Save')).toBeEnabled();
    }
  );

  it('binds unitless report bounds on blur, not on the first keystroke', async () => {
    api.getLabReport.mockResolvedValueOnce({
      ...detail,
      results: [
        {
          ...detail.results[0]!,
          unit: '',
          ref_range_low: 20,
          ref_range_high: 42,
        },
      ],
    });
    renderPage();
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'By report' }));
    fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit report' }));
    change('Unit', 'm');
    change('Unit', 'mmol/mol');
    fireEvent.blur(screen.getByLabelText('Unit'));
    expect(screen.getByLabelText('Low')).toHaveValue('20');
    expect(screen.getByLabelText('High')).toHaveValue('42');
    change('Unit', '%');
    expect(screen.getByLabelText('Low')).toHaveValue('');
    expect(screen.getByLabelText('High')).toHaveValue('');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
    expect(api.saveLabReport.mock.calls[0]?.[0].body.results[0]).toMatchObject({
      unit: '%',
      ref_range_low: null,
      ref_range_high: null,
    });
  });
  it.each(['keep', 'change', 'add'])(
    'allows an existing future date only for saved measurements (%s)',
    async (action) => {
      const imported = {
        ...report,
        origin: 'imported' as const,
        collected_on: '2999-06-10',
      };
      api.listLabReports.mockResolvedValue([
        { ...imported, result_count: 1, marker_ids: ['hba1c'] },
      ]);
      api.getLabReport.mockResolvedValue({
        report: imported,
        results: [
          {
            ...detail.results[0]!,
            entry_date: imported.collected_on,
            source: 'report',
          },
        ],
      });
      renderPage();
      fireEvent.mouseDown(
        await screen.findByRole('tab', { name: 'By report' })
      );
      fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Edit report' })
      );
      change('Lab', 'Updated Lab');
      if (action === 'change') change('Collection date', '2999-06-11');
      if (action === 'add') fireEvent.click(button('Add another measurement'));
      fireEvent.click(button('Review report'));
      if (action !== 'keep') {
        expect(screen.getByText(/Enter a valid collection date/)).toBeVisible();
        expect(api.saveLabReport).not.toHaveBeenCalled();
        return;
      }
      fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.saveLabReport).toHaveBeenCalledTimes(1));
      const saved = first(api.saveLabReport.mock.calls)[0];
      expect(saved).toMatchObject({
        id,
        body: { revision: 3, lab_name: 'Updated Lab' },
      });
      expect(saved.body.entry_date).toBeUndefined();
    }
  );

  it('opens the full report, retains row identities and does not retry a stale revision', async () => {
    api.saveLabReport.mockRejectedValueOnce(new HttpApiError('Stale', 409));
    renderPage();
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'By report' }));
    fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit report' }));
    change('Result', '6.2');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'changed or is unavailable'
    );
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    expect(api.saveLabReport.mock.calls[0]?.[0]).toMatchObject({
      id,
      body: {
        revision: 3,
        results: [{ id: detail.results[0]!.id, value_numeric: 6.2 }],
      },
    });
  });
  it('confirms deletion against the exact report revision and number of rows', async () => {
    api.deleteLabReport.mockResolvedValue(undefined);
    renderPage();
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'By report' }));
    fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete report' })
    );
    expect(
      screen.getByText(/Delete Test Lab.*09:30.*1 measurement/)
    ).toBeInTheDocument();
    fireEvent.click(button('Confirm'));
    await waitFor(() =>
      expect(api.deleteLabReport.mock.calls[0]?.[0]).toEqual({
        id,
        revision: 3,
      })
    );
  });

  it('does not open the standalone editor for a linked row if loading reports fails', async () => {
    api.listLabReports.mockRejectedValue(new HttpApiError('failed', 500));
    api.listLabResults.mockResolvedValue(detail.results);
    renderPage();
    await screen.findByText('Could not load reports. Retry');
    fireEvent.click(await screen.findByRole('button', { name: /HbA1c/ }));
    await screen.findByRole('button', { name: 'Delete result' });
    expect(
      screen.queryByRole('button', { name: 'Edit' })
    ).not.toBeInTheDocument();
    expect(api.updateLabResult).not.toHaveBeenCalled();
  });
  it('refreshes stale history, pins requests to the draft owner and never silently falls back after a 500', async () => {
    api.listLabReports.mockRejectedValueOnce(
      new HttpApiError('Server error', 500)
    );
    renderPage();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Could not load reports. Retry',
      })
    );
    await screen.findByRole('tab', { name: 'By report' });
    expect(api.listLabReports).toHaveBeenCalledWith(0, 21, 'u1');
    fireEvent.click(button('Add lab result'));
    fireEvent.click(button('HbA1c'));
    change('Result', '5');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.saveLabReport.mock.calls[0]?.[1]).toBe('u1')
    );
    expect(api.createLabResult).not.toHaveBeenCalled();
  });

  it('distinguishes identically named catalog and custom markers', async () => {
    api.listLabMarkers.mockResolvedValue([customMarker({ name: 'HbA1c' })]);
    renderPage();
    await screen.findByRole('tab', { name: 'By report' });
    fireEvent.click(button('Add lab result'));
    expect(button('HbA1c Built-in')).toBeInTheDocument();
    fireEvent.click(button('HbA1c Custom'));
    change('Result', '7');
    fireEvent.click(button('Review report'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(
        api.saveLabReport.mock.calls[0]?.[0].body.results[0]
      ).toMatchObject({ custom_marker_id: customMarker().id })
    );
  });

  it('offers report details without mutation controls to a read-only delegate', async () => {
    mockProfile.hasWritePermission = () => false;
    try {
      renderPage();
      fireEvent.mouseDown(
        await screen.findByRole('tab', { name: 'By report' })
      );
      expect(
        screen.queryByRole('button', { name: 'Add lab result' })
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Test Lab/ }));
      await screen.findByRole('dialog');
      expect(
        screen.queryByRole('button', { name: 'Edit report' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Delete report' })
      ).not.toBeInTheDocument();
    } finally {
      mockProfile.hasWritePermission = () => true;
    }
  });
});
