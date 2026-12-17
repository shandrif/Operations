-- Roasted coffee matures 14 days before it goes to the stores. Each product is linked to the roasted stock item it
-- fills, so the Production tab tells how much of each item is still maturing.
ALTER TABLE roastery_products ADD COLUMN stock_item_id INTEGER REFERENCES roastery_stock_items(id);

-- Links where the product and the stock item are plainly the same thing. The roastery links the rest in Products.
UPDATE roastery_products SET stock_item_id = (
  SELECT i.id FROM roastery_stock_items i JOIN roastery_stock_groups g ON g.id = i.group_id
  WHERE g.kind = 'roasted' AND i.name = CASE roastery_products.name
    WHEN 'Roasted Coffee Beans(Brazilian) B2C 250 GM' THEN 'B2C Brazilian 250g'
    WHEN 'Roasted Coffee Beans (Ethiopian) B2C 250 GM' THEN 'B2C Ethiopian 250g'
    WHEN 'Roasted Coffee Beans (Colombian) B2C 250 GM' THEN 'B2C Colombian 250g'
    WHEN 'Roasted Coffee Beans (Passion Fruit) B2C 250 GM' THEN 'B2C Passion Fruit 250g'
    WHEN 'Roasted Coffee Beans (Costarica) B2C 250 GM' THEN 'B2C Costarica 250g'
    WHEN 'Roasted Coffee Beans (Banko Gotiti) B2C 250 GM' THEN 'B2C Banko Gotiti 250g'
    WHEN 'Roasted Coffee Beans (Uganda Mananasi) B2C 250 GM' THEN 'Uganda Mananasi 250g'
    WHEN 'Roasted Coffee Beans (Golden Fruit) B2C 250 GM' THEN 'Golden Fruit 250g'
    WHEN 'UFO FILTER DRIP COFFEE – HALF MILLION BLEND' THEN 'UFO BLEND'
    WHEN 'UFO FILTER DRIP COFFEE - ETHIOPIA' THEN 'UFO ETHIOPIA'
  END
  LIMIT 1
);
