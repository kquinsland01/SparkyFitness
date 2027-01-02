import type { TransactionClient } from '../db/clientScope.js';
import {
  sameLabRangeUnit,
  type LabRangeSnapshot,
  type LabResultResponse,
} from '@workspace/shared';
import { ValidationError } from '../utils/errors.js';

export type RangeWrite = {
  result_id: string;
  original_ranges: LabRangeSnapshot | null;
  current_ranges: LabRangeSnapshot | null;
};

type RangeResult = Pick<
  LabResultResponse,
  'id' | 'unit' | 'value_numeric' | 'marker_key'
>;

export function rangeApplies(result: RangeResult, ranges: LabRangeSnapshot) {
  return (
    result.value_numeric !== null &&
    sameLabRangeUnit(result.unit, ranges.unit, result.marker_key)
  );
}

export function rangeChange(
  result: RangeResult,
  supplied: LabRangeSnapshot | null | undefined,
  previous?: LabResultResponse
): RangeWrite[] {
  if (supplied && !rangeApplies(result, supplied))
    throw new ValidationError(
      'Ranges require a numeric result in the same unit'
    );
  const current =
    supplied === undefined
      ? previous?.ranges &&
        rangeApplies(previous, previous.ranges) &&
        rangeApplies(result, previous.ranges) &&
        sameLabRangeUnit(
          result.unit,
          previous.ranges.unit,
          previous.marker_key
        ) &&
        sameLabRangeUnit(result.unit, previous.unit, previous.marker_key) &&
        sameLabRangeUnit(result.unit, previous.unit, result.marker_key)
        ? previous.ranges
        : null
      : supplied;
  if (!current && !previous?.ranges) return [];
  if (supplied === undefined && current === previous?.ranges) return [];
  return [
    {
      result_id: result.id,
      original_ranges: previous ? null : current,
      current_ranges: current,
    },
  ];
}

/** The first save fixes the original snapshot. Updates can clear or replace only the current one. */
export async function writeLabRanges(
  client: TransactionClient,
  userId: string,
  writes: RangeWrite[]
) {
  if (!writes.length) return;
  const inserted = await client.query(
    `INSERT INTO lab_result_ranges(user_id,result_id,original_ranges,current_ranges)
     SELECT $1,x.result_id,x.original_ranges,x.current_ranges
     FROM jsonb_to_recordset($2::jsonb) AS x(result_id uuid,original_ranges jsonb,current_ranges jsonb)
   ON CONFLICT(result_id) DO UPDATE SET current_ranges=EXCLUDED.current_ranges
     WHERE lab_result_ranges.user_id=$1`,
    [userId, JSON.stringify(writes)]
  );
  if (inserted.rowCount !== writes.length)
    throw new Error('Incomplete lab range update');
}
