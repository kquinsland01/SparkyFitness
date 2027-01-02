-- recorded_at is the database write time. Older readings have no known
-- measurement instant, so leave them NULL rather than guessing from sync time.
ALTER TABLE check_in_measurement_sources
  ADD COLUMN IF NOT EXISTS measured_at timestamptz;
