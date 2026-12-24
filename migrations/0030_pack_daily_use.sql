-- Average daily consumption of each packaging material, typed by the roastery, in the material's unit.
-- Days on hand = the latest stock divided by it.
ALTER TABLE roastery_pack_materials ADD COLUMN daily_use REAL;
