-- Roastery packaging stock from the Warehouse On Hand report (Production Main WH).
-- oracle_item links a material to its warehouse item; used_for lists the products it packs (JSON array of product ids, or "all").
-- The materials are the ones the roastery marked as used in its list of 22 Dec 2026, with their first counts from the report of 2026-12-20.
ALTER TABLE roastery_pack_materials ADD COLUMN oracle_item TEXT NOT NULL DEFAULT '';
ALTER TABLE roastery_pack_materials ADD COLUMN used_for TEXT NOT NULL DEFAULT '[]';

INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('FILM ROLL - Blue (ESP)', 'kg', 'PK01020001', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Ethiopian GUJI Espresso 1 kg bag', 'Roasted Coffee Beans Blend (AAA&AA) (Normal)1KG Bag') ORDER BY id)), 1);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('FILM ROLL - BROWN (DRIP)', 'kg', 'PK01020002', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted Coffee Beans Drip Blend') ORDER BY id)), 2);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('B2B Film Roll Ethiopian 1000G', 'kg', 'PK01020007', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted Coffee Ethiopian Drip Blend 1kg Bag s', 'Roasted Coffee ETHIOPIAN 1Kg (Drip)', 'Roasted Ethiopian 1kg ( For Tiramisu)') ORDER BY id)), 3);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('B2B Film Roll Brazilian 1000G', 'kg', 'PK01020008', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted coffee (Brazilian) 1KG') ORDER BY id)), 4);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('B2B Film Roll Colombian 1000G', 'kg', 'PK01020009', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('ROASTED COFFEE (Colombian) 1 KG') ORDER BY id)), 5);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('B2C COFFEE BAG 250G', 'pcs', 'PK01030043', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted Coffee Beans(Brazilian) B2C 250 GM', 'Roasted Coffee Beans (Ethiopian) B2C 250 GM', 'Roasted Coffee Beans (Colombian) B2C 250 GM', 'Roasted Coffee Beans (Uganda Mananasi) B2C 250 GM', 'Roasted Coffee Beans (Banko Gotiti) B2C 250 GM', 'Roasted Coffee Beans (Passion Fruit) B2C 250 GM', 'Roasted Coffee Beans (Costarica) B2C 250 GM', 'Roasted Coffee Beans (Golden Fruit) B2C 250 GM') ORDER BY id)), 6);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Carton for B2C - 250G Coffee Bags', 'pcs', 'PK01030035', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted Coffee Beans(Brazilian) B2C 250 GM', 'Roasted Coffee Beans (Ethiopian) B2C 250 GM', 'Roasted Coffee Beans (Colombian) B2C 250 GM', 'Roasted Coffee Beans (Uganda Mananasi) B2C 250 GM', 'Roasted Coffee Beans (Banko Gotiti) B2C 250 GM', 'Roasted Coffee Beans (Passion Fruit) B2C 250 GM', 'Roasted Coffee Beans (Costarica) B2C 250 GM', 'Roasted Coffee Beans (Golden Fruit) B2C 250 GM') ORDER BY id)), 7);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('EMPTY CARTON FOR ROASTED COFFEE', 'pcs', 'CN01010053', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Ethiopian GUJI Espresso 1 kg bag', 'Roasted Coffee ETHIOPIAN 1Kg (Drip)', 'Roasted Coffee Beans Drip Blend', 'ROASTED COFFEE (Colombian) 1 KG', 'Roasted Coffee Ethiopian Drip Blend 1kg Bag s', 'Roasted Ethiopian 1kg ( For Tiramisu)', 'Roasted coffee (Brazilian) 1KG') ORDER BY id)), 8);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Valvola - ASV20', 'pcs', 'CN01010017', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('Roasted Coffee ETHIOPIAN 1Kg (Drip)', 'Roasted Coffee Beans Drip Blend', 'Roasted Ethiopian 1kg ( For Tiramisu)', 'ROASTED COFFEE (Colombian) 1 KG', 'Roasted Coffee Ethiopian Drip Blend 1kg Bag s', 'Roasted coffee (Brazilian) 1KG') ORDER BY id)), 9);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Round UFO Coffee Filter', 'pcs', 'PK01030038', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('UFO FILTER DRIP COFFEE – HALF MILLION BLEND', 'UFO FILTER DRIP COFFEE - ETHIOPIA') ORDER BY id)), 10);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Coffee Filter Outer Bag Roll', 'kg', 'PK01030039', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('UFO FILTER DRIP COFFEE – HALF MILLION BLEND', 'UFO FILTER DRIP COFFEE - ETHIOPIA') ORDER BY id)), 11);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Coffee Filter Box', 'pcs', 'PK01030040', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('UFO FILTER DRIP COFFEE – HALF MILLION BLEND', 'UFO FILTER DRIP COFFEE - ETHIOPIA') ORDER BY id)), 12);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('UFO filter coffee Outer Cartoon ( white)', 'pcs', 'CN01010026', (SELECT json_group_array(id) FROM (SELECT id FROM roastery_products WHERE name IN ('UFO FILTER DRIP COFFEE – HALF MILLION BLEND', 'UFO FILTER DRIP COFFEE - ETHIOPIA') ORDER BY id)), 13);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('PLASTIC WRAPPING ROLL', 'roll', 'CN01010042', '"all"', 14);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('Tape for Machine', 'roll', 'CN01010080', '"all"', 15);
INSERT INTO roastery_pack_materials (name, unit, oracle_item, used_for, sort_order) VALUES ('ZIP-ZG20A/3 KM', 'km', 'PK01020098', '[]', 16);

INSERT INTO roastery_pack_material_moves (material_id, date, kind, quantity, note)
SELECT id, '2026-12-20', 'count', CASE oracle_item
  WHEN 'PK01020001' THEN 8823
  WHEN 'PK01020002' THEN 9733.66
  WHEN 'PK01020007' THEN 4104
  WHEN 'PK01020008' THEN 5071
  WHEN 'PK01020009' THEN 4924
  WHEN 'PK01030043' THEN 159900
  WHEN 'PK01030035' THEN 7375
  WHEN 'CN01010053' THEN 21900
  WHEN 'CN01010017' THEN 25000
  WHEN 'PK01030038' THEN 1756000
  WHEN 'PK01030039' THEN 3999.64
  WHEN 'PK01030040' THEN 343600
  WHEN 'CN01010026' THEN 7790
  WHEN 'CN01010042' THEN 245
  WHEN 'CN01010080' THEN 144
  WHEN 'PK01020098' THEN 0
END, 'Warehouse On Hand report, Production Main WH' FROM roastery_pack_materials WHERE oracle_item <> '';

INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
SELECT NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'create', 'packaging material', id,
       json_object('name', name, 'unit', unit, 'oracle_item', oracle_item, 'used_for', json(used_for), 'source', 'Roastery packaging list, 22 Dec 2026')
FROM roastery_pack_materials WHERE oracle_item <> '';
INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
SELECT NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'count', 'packaging material', NULL,
       json_object('date', '2026-12-20', 'source', 'Warehouse On Hand report, Production Main WH', 'items',
         (SELECT json_group_array(json_object('id', p.id, 'name', p.name, 'oracle_item', p.oracle_item, 'quantity', m.quantity))
          FROM roastery_pack_materials p JOIN roastery_pack_material_moves m ON m.material_id = p.id WHERE p.oracle_item <> ''));
