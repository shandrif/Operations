# Procurement: weekly PR and PO reports

**Goal:** Procurement uploads Oracle's two weekly exports (Pending PRs, Pending POs) and the dashboard follows them.

**The files (20 Dec 2026):**
- Pending PRs: one row per requisition line not yet on an order: Requisition, Line, Item, Line Description, Requester,
  Quantity, UOM, Currency, Deliver-to Location, Buyer (can be empty), Category Name, Creation Date. No prices.
- Pending POs: one row per order: Order, Description, Supplier, Ordered, Currency, Status, Creation Date, Buyer,
  Requisition ("Multiple" when there are several).

**Rules:**
- The headings decide which report a file is; the report date comes from the file name and can be changed.
- Every report is kept. The latest by date drives the screens; the one before gives new / cleared since then.
  The same report and date uploaded again replaces the earlier upload.
- A file with a row that cannot be read is refused whole, naming the rows, so totals are never quietly short.
- Days waiting = report date minus creation date.
- Order values are added in SAR at the official pegs (USD 3.75, AED 3.75 / 3.6725). Any other currency is left out of
  the total and named on the screen.

**Pieces:** migration `0028_procurement.sql`; `worker/procurement-calc.ts` (rules, tested); `worker/procurement.ts`
(API: admin or the Procurement manager, audited); `src/departments/procurement/` (Dashboard, Pending PRs, Pending POs,
Uploads, export).
