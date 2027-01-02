import { withClient, type TransactionClient } from '../db/clientScope.js';
import {
  labAliasKey,
  type CreateLabCsvReportBody,
  type LabAlias,
  type LabResultResponse,
} from '@workspace/shared';

import { ValidationError } from '../utils/errors.js';

export async function lookupLabAliases(
  userId: string,
  names: string[],
  authenticatedUserId?: string
): Promise<LabAlias[]> {
  const context = { targetUserId: userId, actorUserId: authenticatedUserId };
  return withClient(context, async (client) => {
    const result = await client.query<LabAlias>(
      `SELECT source_name,normalized_name,marker_key,custom_marker_id FROM lab_csv_marker_mappings
       WHERE user_id=$1 AND normalized_name=ANY($2::text[]) ORDER BY normalized_name`,
      [userId, names.map(labAliasKey)]
    );
    return result.rows;
  });
}

/** Only the resolved targets of rows that actually saved are eligible. */
export async function applyLabAliases(
  client: TransactionClient,
  userId: string,
  actor: string,
  input: CreateLabCsvReportBody['results'],
  saved: LabResultResponse[]
) {
  const changes = new Map<
    string,
    LabAlias & { action: 'remember' | 'forget' }
  >();
  input.forEach(({ mapping }, i) => {
    if (!mapping) return;
    const result = saved[i];
    if (!result) throw new Error('Missing saved lab result');
    const key = labAliasKey(mapping.source_name);
    const previous = changes.get(key);
    if (
      previous &&
      (mapping.action !== previous.action ||
        (mapping.action === 'remember' &&
          (previous.marker_key !== result.marker_key ||
            previous.custom_marker_id !== result.custom_marker_id)))
    ) {
      throw new ValidationError('Choose one mapping per CSV measurement name');
    }
    changes.set(key, {
      ...mapping,
      normalized_name: key,
      marker_key: result.marker_key,
      custom_marker_id: result.custom_marker_id,
    });
  });
  if (!changes.size) return;

  const all = [...changes.values()];
  const forget = all
    .filter((item) => item.action === 'forget')
    .map((item) => item.normalized_name);
  if (forget.length)
    await client.query(
      'DELETE FROM lab_csv_marker_mappings WHERE user_id=$1 AND normalized_name=ANY($2::text[])',
      [userId, forget]
    );
  const remember = all.filter((item) => item.action === 'remember');
  if (!remember.length) return;
  const written = await client.query(
    `INSERT INTO lab_csv_marker_mappings(user_id,source_name,normalized_name,marker_key,custom_marker_id,created_by_user_id,updated_by_user_id)
   SELECT $1,x.source_name,x.normalized_name,x.marker_key,x.custom_marker_id,$2,$2
   FROM jsonb_to_recordset($3::jsonb) AS x(source_name text,normalized_name text,marker_key text,custom_marker_id uuid)
   ON CONFLICT(user_id,normalized_name) DO UPDATE
   SET source_name=EXCLUDED.source_name, marker_key=EXCLUDED.marker_key, custom_marker_id=EXCLUDED.custom_marker_id,
   updated_at=statement_timestamp(),updated_by_user_id=EXCLUDED.updated_by_user_id`,
    [userId, actor, JSON.stringify(remember)]
  );
  if (written.rowCount !== remember.length)
    throw new Error('Incomplete lab mapping update');
}
