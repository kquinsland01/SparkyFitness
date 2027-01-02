CREATE UNIQUE INDEX IF NOT EXISTS idx_lab_markers_user_id_id ON public.lab_markers(user_id,id);

CREATE TABLE IF NOT EXISTS public.lab_csv_marker_mappings (
    user_id UUID NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
    normalized_name TEXT NOT NULL CHECK (char_length(normalized_name) BETWEEN 1 AND 600),
    source_name TEXT NOT NULL CHECK (char_length(source_name) BETWEEN 1 AND 200),
    marker_key TEXT,
    custom_marker_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by_user_id UUID REFERENCES public."user"(id) ON DELETE SET NULL,
    updated_by_user_id UUID REFERENCES public."user"(id) ON DELETE SET NULL,
    PRIMARY KEY(user_id, normalized_name),
    CONSTRAINT lab_csv_marker_mappings_target_check CHECK ((marker_key IS NULL) <> (custom_marker_id IS NULL)),
    CONSTRAINT lab_csv_marker_mappings_owner_fk FOREIGN KEY(user_id, custom_marker_id)
        REFERENCES public.lab_markers(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_lab_csv_marker_mappings_custom ON public.lab_csv_marker_mappings(user_id,custom_marker_id)
  WHERE custom_marker_id IS NOT NULL;
COMMENT ON TABLE public.lab_csv_marker_mappings IS 'Mappings confirmed during CSV review. Changing a mapping never rewrites an earlier result.';
