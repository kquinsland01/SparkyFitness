import { z } from 'zod';
import { labRangeSnapshotSchema } from '../../utils/labRanges.ts';

export const labResultRangesSchema = z.object({
  result_id: z.string().uuid(),
  user_id: z.string().uuid(),
  original_ranges: labRangeSnapshotSchema.nullable(),
  current_ranges: labRangeSnapshotSchema.nullable(),
});
export const labResultRangesInitializerSchema = labResultRangesSchema.partial({
  original_ranges: true,
  current_ranges: true,
});
export const labResultRangesMutatorSchema = labResultRangesSchema
  .pick({ current_ranges: true })
  .partial();
export type LabResultRanges = z.infer<typeof labResultRangesSchema>;
export type LabResultRangesInitializer = z.infer<
  typeof labResultRangesInitializerSchema
>;
export type LabResultRangesMutator = z.infer<
  typeof labResultRangesMutatorSchema
>;
