import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { parseLabRanges } from '@workspace/shared';
import LabRangeBar from '@/pages/Labs/LabRangeBar';
import LabRangeFields from '@/pages/Labs/LabRangeFields';
import { prepareRow, savedRow } from '@/pages/Labs/labReportDraft';
import { result } from './labsTestKit';

jest.mock('react-i18next', () =>
  jest.requireActual('@/tests/mocks/reactI18next')
);
const unit = 'mg/dL';
const ranges = parseLabRanges(unit, {
  optimal: '80–100',
  good: '60–100',
  fair: '40–100',
});

it('renders one labeled track with the highest-priority matching tier and all supplied labels', () => {
  render(<LabRangeBar ranges={ranges} value={62} unit={unit} />);
  expect(
    screen.getByRole('img', { name: '62 mg/dL · Good' })
  ).toBeInTheDocument();
  expect(screen.getByText('Optimal 80–100')).toBeInTheDocument();
  expect(screen.getByText('Fair 40–100')).toBeInTheDocument();
});
it('shows gray gaps and respects strict endpoints without inventing missing bands', () => {
  const separate = parseLabRanges(unit, {
    optimal: '80-100',
    good: '60-79',
    fair: '40-59',
  });
  const { rerender } = render(
    <LabRangeBar ranges={separate} value={79.5} unit={unit} />
  );
  expect(screen.getByRole('img')).toHaveAccessibleName(/No matching range/);
  const partial = parseLabRanges(unit, {
    optimal: '-',
    good: '<30',
    fair: '≤50',
  });
  rerender(<LabRangeBar ranges={partial} value={30} unit={unit} />);
  expect(screen.getByRole('img')).toHaveAccessibleName(/Fair/);
  expect(screen.queryByText(/Optimal/)).toBeNull();
  rerender(<LabRangeBar ranges={partial} value={172.2} unit={unit} />);
  expect(screen.getByRole('img')).toHaveAccessibleName(
    /Outside reported ranges/
  );
});
it('draws nothing for a missing interval, incompatible unit or qualitative result', () => {
  const { rerender, container } = render(
    <LabRangeBar ranges={null} value={62} unit={unit} />
  );
  expect(container).toBeEmptyDOMElement();
  rerender(<LabRangeBar ranges={ranges} value={62} unit="mmol/L" />);
  expect(container).toBeEmptyDOMElement();
  rerender(<LabRangeBar ranges={ranges} value={null} unit={unit} />);
  expect(container).toBeEmptyDOMElement();
});
it('restores only the selected row and prevents carrying the ranges to another unit', () => {
  const row = savedRow(
    result({ unit, original_ranges: ranges, ranges: null }),
    [],
    {}
  );
  const change = jest.fn();
  const { rerender } = render(<LabRangeFields row={row} change={change} />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Restore original ranges' })
  );
  const restored = { ...row, ...change.mock.calls[0][0] };
  expect(prepareRow(restored).result?.ranges).toEqual(ranges);
  expect(prepareRow(row).result?.ranges).toBeUndefined();
  const changed = { ...restored, unit: 'mmol/L' };
  expect(prepareRow(changed).error).toBe('bands');
  rerender(<LabRangeFields row={changed} change={change} />);
  expect(
    screen.getByRole('button', { name: 'Restore original ranges' })
  ).toBeDisabled();
});

it('lists the supplied ranges for a qualified bound without plotting or classifying it', () => {
  render(<LabRangeBar ranges={ranges} value={62} qualified unit={unit} />);
  expect(screen.getByText('Good 60–100')).toBeInTheDocument();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(screen.queryByText('Good')).not.toBeInTheDocument();
});
