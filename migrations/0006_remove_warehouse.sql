-- The Warehouse department is removed from the app: its tables, its activity-log entries and the department itself.
-- Only test data existed (5 mug counts, 1 count link), and no user belonged to the department.
DROP TABLE IF EXISTS count_links;
DROP TABLE IF EXISTS wh_ordering;
DROP TABLE IF EXISTS wh_shipments;
DROP TABLE IF EXISTS wh_mug_counts;
DROP TABLE IF EXISTS wh_mugs;
DROP TABLE IF EXISTS wh_warehouses;
DELETE FROM audit_log WHERE department_id = (SELECT id FROM departments WHERE slug = 'warehouse');
UPDATE users SET department_id = NULL, active = 0 WHERE department_id = (SELECT id FROM departments WHERE slug = 'warehouse');
DELETE FROM departments WHERE slug = 'warehouse';
