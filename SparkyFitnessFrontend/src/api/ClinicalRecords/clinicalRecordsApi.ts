import { ownerHeaders } from '@/api/ownerHeaders';
import { apiCall } from '@/api/api';
import type {
  ParsedVital,
  ParsedLab,
  ParsedImmunization,
  ClinicalImportPreviewResponse,
  ClinicalImportExecuteRequest,
  ClinicalImportExecuteResponse,
} from '@workspace/shared';

export type {
  ParsedVital,
  ParsedLab,
  ParsedImmunization,
  ClinicalImportPreviewResponse,
  ClinicalImportExecuteRequest,
  ClinicalImportExecuteResponse,
};

export async function previewClinicalRecords(
  file: File,
  owner?: string
): Promise<ClinicalImportPreviewResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return apiCall<ClinicalImportPreviewResponse>(
    '/v2/clinical-records/preview',
    {
      method: 'POST',
      ...ownerHeaders(owner),
      body: formData,
      isFormData: true,
      suppressErrorToast: true,
    }
  );
}

export async function executeClinicalImport(
  payload: ClinicalImportExecuteRequest,
  owner?: string
): Promise<ClinicalImportExecuteResponse> {
  return apiCall<ClinicalImportExecuteResponse>('/v2/clinical-records/import', {
    method: 'POST',
    ...ownerHeaders(owner),
    body: payload,
    suppressErrorToast: true,
  });
}
