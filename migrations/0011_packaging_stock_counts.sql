-- Packaging stock is now a plain count: the latest count is the stock. Product packaging recipes are no longer used
-- (the table was empty). Material receipts already entered stay in the moves table and show in history only.
DROP TABLE roastery_pack_recipe;
