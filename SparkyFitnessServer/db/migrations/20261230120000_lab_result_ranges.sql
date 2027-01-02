-- The pair protects against attaching one user's intervals to another user's result.
CREATE UNIQUE INDEX IF NOT EXISTS idx_lab_results_user_id_id ON public.lab_results (user_id, id);

CREATE TABLE IF NOT EXISTS public.lab_result_ranges (
    result_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    original_ranges JSONB,
    current_ranges JSONB,
    CONSTRAINT lab_result_ranges_owner_fk FOREIGN KEY (user_id, result_id)
        REFERENCES public.lab_results(user_id, id) ON DELETE CASCADE,
    CONSTRAINT lab_result_ranges_original_check CHECK (
        original_ranges IS NULL OR
        (jsonb_typeof(original_ranges) = 'object' AND original_ranges @> '{"version":1}')
    ),
    CONSTRAINT lab_result_ranges_current_check CHECK (
        current_ranges IS NULL OR
        (jsonb_typeof(current_ranges) = 'object' AND current_ranges @> '{"version":1}')
    )
);
CREATE INDEX IF NOT EXISTS idx_lab_result_ranges_user ON public.lab_result_ranges (user_id);
COMMENT ON TABLE public.lab_result_ranges IS 'Report-specific Optimal, Good and Fair intervals. Never defaulted from a marker.';
COMMENT ON COLUMN public.lab_result_ranges.original_ranges IS 'What accompanied the first save. NULL if the report supplied none.';
COMMENT ON COLUMN public.lab_result_ranges.current_ranges IS 'Currently displayed intervals in the stated unit. NULL when cleared.';
