-- Kg per machine hour and kg per labour hour are worked out batch by batch. Each machine has a standard batch time
-- and a standard number of staff, entered once; each batch keeps the minutes and staff it was saved with, so
-- changing a machine's standard later does not change past figures.
ALTER TABLE roastery_machines ADD COLUMN minutes_per_batch REAL;
ALTER TABLE roastery_machines ADD COLUMN staff REAL;
UPDATE roastery_machines SET minutes_per_batch = ROUND(60.0 / batches_per_hour, 2) WHERE batches_per_hour > 0;
ALTER TABLE roastery_batches ADD COLUMN minutes REAL;
ALTER TABLE roastery_batches ADD COLUMN staff REAL;
-- Batches already saved take the machine's batch time; staff was never recorded, so it stays empty.
UPDATE roastery_batches SET minutes = (SELECT minutes_per_batch FROM roastery_machines m WHERE m.id = roastery_batches.machine_id) WHERE minutes IS NULL;
