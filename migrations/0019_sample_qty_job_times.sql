-- Green bean samples: how much of the sample came, in grams (0 to 1,000). Empty for samples entered before.
ALTER TABLE roastery_green_samples ADD COLUMN qty_g REAL CHECK (qty_g IS NULL OR (qty_g >= 0 AND qty_g <= 1000));

-- Maintenance jobs: the date and time the job started and ended (YYYY-MM-DDTHH:MM, Saudi time) instead of only the
-- day it was done, so the time a job took shows, in hours or days. The live table had no jobs when this ran.
ALTER TABLE roastery_maint_jobs ADD COLUMN started_at TEXT;
ALTER TABLE roastery_maint_jobs ADD COLUMN ended_at TEXT;
ALTER TABLE roastery_maint_jobs DROP COLUMN done_date;
