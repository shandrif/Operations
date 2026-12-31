-- Maintenance jobs: the spare parts used, typed freely. Empty when none were used.
ALTER TABLE roastery_maint_jobs ADD COLUMN spare_parts TEXT NOT NULL DEFAULT '';
