-- A roastery stock lot can be linked to an Oracle item code: each On Hand report the Warehouse department uploads
-- then becomes that lot's count (worker/bean-soh.ts). '' = not linked; one code is linked to one lot at most.
ALTER TABLE roastery_stock_items ADD COLUMN oracle_item TEXT NOT NULL DEFAULT '';

-- The green lots whose name and quantity match the warehouse's report of 20 Dec 2026 (roastery count of 15 Dec).
UPDATE roastery_stock_items SET oracle_item = 'RM01010008' WHERE id = 1 AND name = 'Ethiopian Espresso';
UPDATE roastery_stock_items SET oracle_item = 'RM01010009' WHERE id = 15 AND name = 'Uganda';
UPDATE roastery_stock_items SET oracle_item = 'RM01010022' WHERE id = 18 AND name = 'Columbia Fresa';
UPDATE roastery_stock_items SET oracle_item = 'RM01010023' WHERE id = 20 AND name = 'Yirgacheffee Banko Gotiti';

INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
SELECT NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'update', 'stock item', id,
       json_object('name', name, 'oracle_item', oracle_item, 'reason', 'Linked to the warehouse On Hand report')
FROM roastery_stock_items WHERE oracle_item <> '';
