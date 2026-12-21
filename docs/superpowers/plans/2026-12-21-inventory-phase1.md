# Inventory Phase 1: Stock on hand

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The app replaces the "AI Inventory V2" artifact, one phase at a time. Phase 1 gives the Inventory
department stock on hand for every item and warehouse, and the mug stock report with photos. Teams upload
Oracle's On Hand report in the app, and a refresh button reloads the latest upload. Numbers must match the
artifact exactly for the same uploads.

**Source of truth for rules:** the artifact's code (a copy of the version dated 20 Dec 2026), not guesses.
Rules copied:
- Warehouse names: Oracle organisation names are matched the way the artifact does (`normWh`), to 9 warehouses.
- Usable stock = quantity with no subinventory + main and Receiving subinventories (`SUBTAB`, `MAINSUB`, codes
  ending in 2). Stage is left out. Defective subinventories count as Expired for food items, Defective for others.
  Other subinventories count as Slow / held.
- Food: `autoFood` by category and name, mugs are never food, `DATED0` cleaners count as food here.
- Which lines exist: the snapshot's lines (26 Oct 2026), plus any line that moved in an uploaded day, plus an on-hand
  line whose item is already known and which is not on the snapshot's excluded list (`canAdd`).
- Mugs: the team's mug catalogue (code, photo, group, row, team name) plus any item whose name contains "mug";
  PK codes (stickers, boxes) are left out of the mug report. Riyadh column = Main WH + Main WH-2 + Production Main WH.

**Not in Phase 1** (later phases): cover days and statuses, POs, PRs, expiry, aging, ABC, capacity, value, sales,
plans, decisions. The movements report upload comes with phase 2; until then the 49 days already uploaded to the
artifact are imported once.

## Data model (migration `0021_inventory.sql`)
| Table | What |
|---|---|
| departments | new row: slug `inventory`, "Inventory" |
| inv_base_lines | warehouse, item, name, uom: the artifact's snapshot lines (26 Oct 2026) |
| inv_excluded | warehouse, item: snapshot lines left out for no 2026 movement |
| inv_item_names | item, name: other names the artifact uses to spot mugs (new items list) |
| inv_moves | date, warehouse, item, issued, received, name, uom: daily movements after 26 Oct |
| inv_onhand_uploads | id, stock_date, file_name, line_count, uploaded_by, uploaded_at |
| inv_onhand | upload_id, warehouse, item, description, uom, subinventory, quantity |

## Files
- `worker/inventory-calc.ts` + test: warehouse matching, subinventory classes, food, mugs, line building, mug report
- `worker/inventory.ts`: `GET /api/inventory/stock`, `POST /api/inventory/onhand` (admin or Inventory manager; audited)
- `scripts/import_inventory.py`: artifact data (snapshot, excluded, names, movements, latest on-hand) → SQL
- `public/mugs/*.jpg`: the 52 mug photos
- `src/departments/inventory/`: Stock on hand, Mugs, Upload; export sheets

## Tasks
1. Calc module: tests first (rules above, with cases taken from the artifact's data) → implementation → pass
2. Migration + routes + import script → load locally
3. Check: totals per warehouse and the mug report equal what the artifact computes from the same data
4. Screens: Stock on hand (warehouse and category filters, search, item detail by warehouse and subinventory),
   Mugs (photos, groups, subtotals), Upload (stock date + file), refresh button, Excel export
5. Browser check desktop and phone; typecheck; tests; commit and push
