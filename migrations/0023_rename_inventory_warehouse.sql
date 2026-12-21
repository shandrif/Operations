-- The department is called Warehouse; the slug stays `inventory` so links and the manager's access keep working.
UPDATE departments SET name = 'Warehouse' WHERE slug = 'inventory';
