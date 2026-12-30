-- Deleting a keyed report removes its results and clears the collection
-- details. Keep the existing unique (user_id, client_request_id) reservation
-- so a delayed retry cannot re-create the report or repeat its side effects.
ALTER TABLE public.lab_reports ADD COLUMN IF NOT EXISTS retired BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.lab_reports DROP CONSTRAINT IF EXISTS lab_reports_retired_check;
ALTER TABLE public.lab_reports ADD CONSTRAINT lab_reports_retired_check CHECK (
    NOT retired OR (client_request_id IS NOT NULL AND lab_name IS NULL
        AND collected_on IS NULL AND collected_time IS NULL)
);
COMMENT ON COLUMN public.lab_reports.retired IS 'Deleted report. The retry key is unavailable for reuse.';
