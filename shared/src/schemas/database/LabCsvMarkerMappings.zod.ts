import { z } from 'zod';
export const labCsvMarkerMappingsSchema = z.object({
  user_id: z.string().uuid(),
  normalized_name: z.string().min(1).max(600),
  source_name: z.string().min(1).max(200),
  marker_key: z.string().nullable(),
  custom_marker_id: z.string().uuid().nullable(),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
  created_by_user_id: z.string().uuid().nullable(),
  updated_by_user_id: z.string().uuid().nullable(),
});
export const labCsvMarkerMappingsInitializerSchema =
  labCsvMarkerMappingsSchema.partial({
    created_at: true,
    updated_at: true,
    created_by_user_id: true,
    updated_by_user_id: true,
  });
export const labCsvMarkerMappingsMutatorSchema =
  labCsvMarkerMappingsInitializerSchema
    .omit({ user_id: true, normalized_name: true })
    .partial();
export type LabCsvMarkerMappings = z.infer<typeof labCsvMarkerMappingsSchema>;
export type LabCsvMarkerMappingsInitializer = z.infer<
  typeof labCsvMarkerMappingsInitializerSchema
>;
export type LabCsvMarkerMappingsMutator = z.infer<
  typeof labCsvMarkerMappingsMutatorSchema
>;
