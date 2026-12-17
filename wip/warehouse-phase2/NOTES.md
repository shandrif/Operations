# Warehouse phase 2 (parked, not checked, not live)

Built by the first build pass on 2026-12-16; the independent check pass did not run (usage limit), and the
history part (Mug SOH / shipments / ordering history import) was never built. Files keep their real repo paths
under this folder: move them back, renumber migrations after the latest one, register routes in worker/warehouse.ts
(r.route), tabs in src/departments/index.ts + WarehouseHome.vue, and exports in warehouse/export.ts.
Inputs used: Weekly_Warehouse_Report.xlsx; per-sheet spec was in the session scratchpad.

## KPIs
**import_summary**: scripts/wh_import/kpis.py build(wb_f, wb_v) reads KPIs!A3:F10 and U3:U10 for the definitions: category, goal, name, target, direction ('Higher/Lower is Better' becomes higher/lower), weight and notes. The sort order is the sheet row order. The unit is set to pct when the target is ≤1 and the values are ≤1.5, otherwise number, so Cases/hr and RM turns come in as number and the other six as pct. It also reads G3:Q10 as monthly values: the year comes from the A1 title (2026) and the month from the G2:Q2 headers, so Jan..Nov map to 2026-01..2026-11. Definitions are upserted with ON CONFLICT(name) DO UPDATE. Migration 0006 also seeds the same 8 definitions, so the app works before the import runs, and the upsert leaves them unchanged. For each KPI, the 2026 values are deleted before they are inserted, so re-running gives the same result. The script does not touch other modules' tables. It does not import R:T, the X3:X6 summary, the duplicate C14:G23 block, or R5's hardcoded RM-turns average of 4. The result is 104 SQL statements: 8 KPIs and 88 values. Checks returned: kpis=8, values=88, value_sum=753.757 (matches the sheet's G3:Q10 total), weight_sum=1.0, excel_overall_with_hardcoded_rm=0.93958, excel_green_yellow_red=(3,3,2), year=2026.

**checks**: Verification script: /tmp/claude-0/s/458883771681/scratchpad/verify_kpis.py. It loads migrations 0001-0006 into an in-memory sqlite with foreign keys on, then runs the import twice to show it is idempotent. Results:
- The seeded definitions are identical before and after the import.
- 88 values loaded, with a sum of 753.757, equal to the sheet's G3:Q10.
- The weights sum to 1.0.
- Recomputing the sheet's overall from the database, using the sheet's hardcoded RM average of 4, gives 0.939577. This equals the cached X3.
- With the true RM average the overall is 0.895637, which is what the app shows.
- The calc tests also reproduce the cached S3:S10 values (except row 5) and the Green/Yellow/Red counts of 3/3/2.
- The route SQL was run against the schema: the ON CONFLICT upsert, DISTINCT years and MAX(month) queries, and UPDATE … RETURNING all work.
- The CHECK constraints reject months '2026-13', '2026-1' and 'abcd-01' and a direction of 'up'.

**deviations_from_excel**: 1) RM turns Average (R5) is calculated as AVERAGE(Jan..Nov) = 0.705 instead of the hardcoded 4. Its % vs target falls from 53.3% to 9.4% and stays Red, and the overall drops from 94.0% to 89.6%. 2) The overall excludes KPIs with no values from both the weighted sum and the weight total. The sheet's SUMPRODUCT/SUM counts a blank % as 0 but keeps its weight; with today's fully filled data the result is the same. 3) Status is decided on % vs target rounded to 6 decimals, so floating-point noise (for example 0.99/0.99) cannot flip Green to Yellow. 4) % vs target is blank when the divisor is 0, the same as the sheet's IFERROR. 5) The scorecard has a December column; the sheet stops at Nov. 6) The duplicate presentation block C14:G23 is dropped. 7) Direction is shown as a ≤ or ≥ sign beside the target, with a tooltip; the sheet hides that column. 8) Removed KPIs stay on the scorecard, greyed and read-only, only for years where they have values. 9) The export mirrors A2:U10 for Jan up to the chosen month, matching the sheet's 'Jan to Nov' title. The X3:X6 summary panel goes on a separate 'KPI summary' sheet.

**open_questions_for_department**: 1) Number of RM turns: the target is 7.5, which looks annual (the note says 15 turns a year, or 1.25 a month), but the monthly values are monthly turns (0.5-0.9), and the sheet's average was typed as 4. Should the target be monthly (0.625 or 1.25), or should the monthly values be annualised? Which annual target is right, 7.5 or 15? The lower block also shows a third figure, 2.9. 2) Stock variance (SAR): the name and note say an SAR amount (target under 30,000 SAR, ideally zero, where lower is better). The target (0.999) and the values (0.97-0.99) are accuracy ratios, though, and with 'Lower is Better' a lower accuracy scores higher (0.98 against 0.999 counts as 101.6%, Green). Should this KPI be the variance in SAR (unit SAR, lower is better, target 30,000) with monthly SAR amounts, or an accuracy % with higher is better? The app can hold either: the manager can change the unit, target and direction in the edit window, but the existing values would need re-entering. 3) Secondary logistics cost %: the note says it is within budget at 1.3%, but against the 1% target it is Red. Is 1% the right target? 4) Several KPIs are the same every month (OTIF 99%, SLOB 99%, utilisation 85%). Are these measured or estimated? Could the logistics %, OTIF and utilisation come from the app's other modules instead of being typed?

**verification**: 1) Schema and import were run in an in-memory sqlite with the real workbook, and all assertions passed (see checks). 2) `npx vitest run worker/wh/kpis-calc.test.ts`: 15 of 15 tests pass. The tests were written before kpis-calc.ts and reproduce the sheet's cached S3:S10 values, statuses, counts and overall. 3) `npx vue-tsc --noEmit`: no errors at all, including in worker/wh/kpis*.ts and src/departments/warehouse/kpis/. Integration still to do: mount `kpis` at /api/warehouse/kpis in worker/index.ts or warehouse.ts, add a 'KPIs' tab pointing to src/departments/warehouse/kpis/KPIs.vue, add `sheets` from src/departments/warehouse/kpis/export.ts to the warehouse export, and apply migration 0006. Wrangler was not run and nothing was committed.

Routes: GET / (optional ?year=YYYY): the scorecard for one year. If no year is given it uses the year of the latest month that has values. Returns { year, latest, years[], kpis[] (all definitions, including removed ones), values[] (kpi_id, month, value) for that year }; PUT /values/:kpi/:month with body { value: number|null }: sets one KPI's value for one month (YYYY-MM). A blank or null value deletes it. It is refused for a removed KPI. The log entry (create, update or delete of kpi_value) records the KPI, the month, and the old and new values; POST /defs: creates a KPI definition (category, goal, name, unit pct|number|sar, target, direction higher|lower, weight 0..1, sort_order, notes, active). A duplicate name returns 409. The log entry is a create of kpi; PATCH /defs/:id: edits any subset of the definition fields. { active: false } removes the KPI and { active: true } puts it back; values are kept either way. The log entry (update, remove or restore of kpi) records { field: { old, new } } for each field that changed

## Stock & logistics
**import_summary**: scripts/wh_import/finance.py defines build(wb_f, wb_v) and returns 53 SQL statements and a checks dict. It loads 24 months (2025-01 to 2026-12) into wh_finance_months and the 28 January 2026 lines from Sheet9 into wh_logistics_lines.

Where each field comes from:
- **2026 sales and logistics cost:** 'Logistics vs. Sales' A3:C13.
- **2026 old and approved budgets:** G3:H14, all 12 months, so December 2026 has budgets only.
- **2026 shipping cost:** I19:I27.
- **2025 logistics cost (invoice), sales and branches:** the N:R block, rows 3-14.
- **2026 branches:** R15:R25.
- **Purchases:** C35:C40.
- **Closing stock and notes:** the '2025' sheet E2:E24, using its unrounded values. This covers January 2025 to November 2026.

Safety checks during the import:
- It asserts that each month label matches its row.
- It asserts that the typed copies (I = C, and the 2026 O/P rows = block A) agree before ignoring them.
- It asserts trips x price = cost excl. VAT on every Sheet9 line.

Notes are translated through a fixed Arabic-to-English map: Stock stable, Ramadan, Increased shipment receipts, Continued growth, Seasonal receipts and extra shipments, Coffee and cups receipts, Coffee and chocolate receipts. The import stops if it finds a note it cannot translate.

Descriptions have their whitespace collapsed. Month rows are upserted with ON CONFLICT(month) DO UPDATE, touching only the imported fields, and the invoice lines of the imported months are deleted and re-inserted. Running the SQL twice gives the same result. No other module's tables are touched.

Running `python3 -I scripts/wh_import/finance.py <xlsx>` prints the statement count and each check next to the workbook's cached cell.

**checks**: Every check matches the workbook's cached total except one, which differs by design.

| Check | Value |
|---|---|
| 'Logistics vs. Sales'!I15, actual 2026 total | 8,741,565 |
| G15, old budget total | 10,600,602 |
| H15, approved budget total | 10,258,007.22 |
| B15, 2026 sales average | 58,008,940.81 |
| I31, shipping cost average | 376,567.61 |
| O27, invoice average 2025-26 | 722,242.91 |
| P27, sales average 2025-26 | 56,100,463.95 |
| C41, purchases total | 112,000,000 |
| '2025'!E25, closing stock average | 29,656,082.86 |
| '2025'!I25, 2025 sales average | 54,351,026.83 |
| Sheet9 F30 / G30 / H30 (excl. VAT / VAT / incl. VAT) | 727,100 / 109,065 / 836,165 |
| 'Stock &logistic Value   '!E14, closing stock 2026 average | 35,481,816.49 (workbook 35,481,816.52) |

The one difference (0.03 SAR) is because that sheet rounds the September value to 35,540,044, while the import uses the unrounded 35,540,043.72 from the '2025' sheet.

Other counts: 24 months, 28 invoice lines.

**deviations_from_excel**: 1. **Averages and totals ignore empty months.** The Excel mixed ranges: D15 averaged Jan-Jul only, K15 Jan-Sep only, K31 counted a 0, T27 counted a 0. Now every average skips months with no figure, and every total adds only the months that have one.
2. **No zeros or #DIV/0! for missing inputs.** A missing input or a zero divisor now gives a blank figure. This covers K14, M14, K28, T26, J10, J28:J31 and the -100% / -48.5M December rows.
3. **Stock change and % growth are always calculated.** January is compared with the December before (2026 January gives -1,588,278.39 / -3.78%), and July 2026 is calculated too (the Excel had typed 0s in F2, F8, G8, G26).
4. **RM turns are worked out from the stored closing stock.** Beginning stock = previous month's unrounded closing stock and average inventory = (previous + closing)/2. This removes the typos B35 (2,000,000 short) and F35 (1,000,000 over). As a result, January 2026 COGS is 21,588,278 (Excel 19,588,279) and January turnover differs; February to June match the Excel to about 4 decimals. The 6-month turns total still adds up the monthly turns, as G41 did.
5. **Sales are not shifted.** The '2025' sheet's shifted June-August 2026 sales (I19:I21) are not imported, so stock % of sales uses each month's own sales.
6. **The approved budget is imported as typed.** It is not re-derived as old budget minus 28,549.565. In the app it is a plain input.
7. **Duplicated typed copies are not stored.** Actual (I), the block C/D copies and the Stock sheet copies all come from the single month row.
8. **The "Status" column is dropped.** It was empty in the Excel.
9. **Invoice dates are not stored.** These are the irregular dates in 'Logistics vs. Sales' column N for 2026.
10. **Cost per branch per day still divides by 30**, as the Excel does.
11. **Invoice amounts are now calculated.** Sheet9 had typed values; the app works out excl. VAT = trips x price, VAT 15% and incl. VAT, rounded to the halala. The imported lines reproduce the typed totals exactly.
12. **Table names differ from the spec.** The tables are wh_finance_months and wh_logistics_lines rather than the spec's suggested wh_monthly, to avoid clashing with other modules. Other modules that need branches or sales can read wh_finance_months.

**open_questions_for_department**: 1. Sheet9 descriptions say "Cyrillic" (for example "Riyadh Cyrillic factory"). What site is this, perhaps the central kitchen? It was imported as written.
2. Sheet9 says "Total before discount". Is there ever a discount on the logistics invoice, and should the logistics cost be the amount after it?
3. Is the approved budget always the old budget minus a flat 28,549.57 a month (342,594.78 a year), or is it set month by month? Who enters budgets: the Manager or only Admin? Right now both can.
4. The RM turns purchases are round placeholders (20M / 16M) and stop in June 2026. Are real purchase values available, and should turns continue past June?
5. The column N dates for 2026 (for example 2026-01-07 and 2026-02-13) look like invoice dates. Do they need to be kept?
6. Should cost per branch per day use the real number of days in the month instead of 30?
7. The November 2026 stock jump (+13.7M, +39%) has no note. The Notes field is now on each month.

**verification**: 1. **Schema and import:** a Python script (/tmp/claude-0/s/458883771681/scratchpad/fin_verify.py) built an in-memory sqlite DB from migrations 0001-0005, the other agent's 0006_wh_kpis and my 0007. It ran build() SQL twice against the real workbook (idempotent: 24 months, 28 lines both times) and asserted every check against the cached cells; all OK. In the same DB, the CHECK constraints rejected month '2026-13', negative sales and an empty description. The route SQL (upsert with RETURNING, the line_no subquery, the copy INSERT...SELECT, the line_months grouping) also ran there.
2. **Routes:** a temporary vitest smoke test (deleted afterwards) mounted worker/wh/finance.ts on node:sqlite as a fake D1 with the auth middleware stubbed. It exercised every route: partial PUT, the 400s for bad month, negative value, fractional branches and empty body, add/patch/delete line, use-invoice (67,100), copy then 409 on a second copy, GET months and lines. It confirmed 8 audit_log entries with old and new values.
3. **Formula tests:** `npx vitest run worker/wh/finance-calc.test.ts` passes, 10 tests. They are written against real Excel figures: D3, J3, K3, M3, J19, K19, S15, T15, '2025'!F14/G14, J2, G36 and the Sheet9 lines.
4. **Type check:** `npx vue-tsc --noEmit | grep -E "wh/finance|warehouse/finance/"` gives no output; the whole project currently has 0 TS errors.
5. **Not done:** wrangler was not run and nothing was committed. The integrator still needs to:
   - mount `worker/wh/finance.ts` at /api/warehouse/finance;
   - add the tab 'Stock & logistics' pointing to `StockLogistics.vue`;
   - add `sheets` from `finance/export.ts` to the warehouse export;
   - add `scripts/wh_import/finance.py` to the import runner.

Routes: GET /months: every row of wh_finance_months (inputs only), plus line_months [{month, lines}] for the months that have invoice lines; PUT /months/:month: upserts one or more inputs (sales, logistics_cost, ship_cost, budget_old, budget_new, closing_stock, branches, purchases, note). Only the fields sent change. Numbers must be 0 or more; branches must be a whole number; null clears a field. Logs the old and new value of each field.; POST /months/:month/use-invoice: sets the month's logistics_cost to the invoice-lines total excl. VAT, worked out by invoiceTotals in the calc file. Returns 400 if the month has no lines. Logs old and new.; GET /lines?month=YYYY-MM: that month's invoice lines, ordered by line_no; POST /lines: adds a line {month, description, branches?, trips, unit_price}. line_no is the next number for the month. Logs it.; POST /lines/copy {month}: copies the previous month's lines into an empty month. Returns 409 if the month already has lines and 400 if the previous month has none. Logs it.; PATCH /lines/:id: partial edit of description, branches, trips or unit_price. Logs only the changed fields, with old and new values.; DELETE /lines/:id: deletes the line and logs the full removed row

## B2B sales
**import_summary**: The import is scripts/wh_import/b2b.py, build(wb_f, wb_v) -> (1943 SQL statements, checks). The year is 2026, not the spec's guess of 2025. Evidence: the workbook was created on 2026-02-08 and last saved on 2026-12-13. December in 'B2B' is a part month (482k SAR against 3.07M in November), which fits a snapshot taken on 13 Dec 2026; a 2025 report would have been complete by the time the file existed. Every other sheet is 2026 (Summary 'Dec 2026 – Week 3', Logistics vs Sales 2026). 'B2B Sales' 'Aug (till 17)' therefore means 17 Aug 2026.

What it loads:
- 40 customers: the 39 rows of the B2B customer block, plus 'Keeta Technologies Arabia Limited', which appears only in B2B Sales.
- 47 products, with categories from B2B Sales column B. 29 have a category; 18 do not.
- 451 customer-months from B59:AA97. Blank cells are skipped and zeros are kept. The X59 comment becomes the note 'Credit note' on Ninja Retail Company, 2026-09.
- 564 product-months from B4:AA50.
- 93 lines with 744 line-months: Jan to Aug from D:K, Q as the total sales, sales_through = 2026-08-17.

Idempotency: customers and products are inserted with ON CONFLICT(erp_name), and products only get a category filled when it is blank. The 2026 month rows, lines and line-months are deleted and re-inserted. Ids are found by ERP name subselects, not hardcoded.

Arabic-only customer names are stored with an English transliteration as the name, and the exact ERP text is kept as erp_name. The Arabic half of bilingual product names is dropped.

Every check equals the workbook's cached totals:
- N51 product qty: 1,405,213
- AB51 product sales: 22,366,115.39
- N98 customer qty: 1,405,216
- AB98 customer sales: 22,366,115.39
- AD98 with VAT: 25,721,032.69
- AA98 December sales: 482,425.62
- Sum of D96:O96 line qty: 815,732
- Q96 line sales: 11,441,616.10

All 12 monthly Grand Total cells (rows 51 and 98, qty and sales) also match.

**checks**: I ran the full import twice into an in-memory SQLite database (migrations 0001-0005 plus 0008, foreign keys on). The second run proved it is rerunnable. The figures in the database match the workbook: N51, AB51, N98, AB98, AD98, AA98, D96:O96 and Q96, plus every month of rows 51 and 98 for qty and sales. Counts: 40 customers, 47 products, 93 lines, 744 line-months.

I also bundled worker/wh/b2b.ts with esbuild and ran it under node:sqlite with a fake D1 and KV and an admin session, against the imported data, exercising every route:
- GET / defaults to 2026. The calc totals over the API data match AB98, N98, AD98 and N51. Line totals are 815,732 and 11,441,616.10, and R3 = 0.459.
- reconcile finds May -397, Jun +397 and Jul -3 units (product minus customer), with sales equal.
- The 400 cases (bad year or month, fractional qty, non-numeric sales, a line date or month outside the line's year), 404 cases, 409 duplicates, and create, update, clear and delete all behave correctly.
- All 13 writes produced audit_log rows, and edits carry old and new values.

Finally, I ran export.ts against the same API: 5 sheets, with Grand Total rows equal to the Excel totals.

**deviations_from_excel**: - Only inputs are stored. N, AB, O, AC, AD, the grand totals, P (Total QTY), R and S are worked out in worker/wh/b2b-calc.ts.
- Shares with a zero denominator show as blank instead of the Excel's IFERROR 0.
- 'B2B Sales' P37 is a hardcoded 0 in the Excel. The app sums the months, so that line totals -1, and i9's % of customer becomes 100%. The Excel's P96 is 815,733; the app's line total is 815,732, which equals the sum of the sheet's own monthly totals D96:O96.
- The two 'B2B' blocks are kept separate, as in the Excel, because they do not reconcile: product minus customer is May -397, Jun +397, Jul -3 units. Instead of hiding the difference, the screen shows a reconciliation notice.
- The by-customer view lists every active customer. That includes Keeta, which is only in 'B2B Sales', so the app shows 40 customer rows where the Excel shows 39. Removed customers or products appear only in years where they have figures.
- English-only rule: the 12 Arabic-only customers have transliterated English names, with the ERP text kept as erp_name. The 6 bilingual product names lose their Arabic half.
- Typos from the ERP are kept as they are: 'Whole been', 'ABANA Enterprices', 'Rfouf Al Bon'.
- On screen, net sales are rounded to whole SAR and the measure is toggled (sales or qty) instead of showing both 12-month blocks side by side. The Excel export keeps both blocks, with qty in #,##0 and sales in #,##0.00.
- The export's 'B2B Sales' sheet adds a 'Net sales up to' column, because the period total covers only 1 Jan to 17 Aug.
- The VAT rate is fixed at 15% (VAT_RATE in the calc file), as the sheet's =AB*1.15. It is not a setting.

**open_questions_for_department**: 1. These figures come from the ERP. Do you want a monthly upload of the ERP export (CSV or Excel paste of customer, product, qty and net sales) in place of typing each month? If so, which ERP report and which columns? An upload could also fill the product and customer views from one source, so they always reconcile.
2. Is 'Keeta Technologies Arabia Limited' (in 'B2B Sales' only) the same customer as 'شركة كيمارت تريدينج ليميتيد' (imported as 'Keemart Trading Limited', in 'B2B' only)? If so, we will merge them.
3. Please confirm or correct the English names we gave the 12 Arabic-only customers.
4. Which month or months are wrong in May, Jun and Jul, where the product view and the customer view differ by 397, 397 and 3 units?
5. Which categories should the 18 products that 'B2B Sales' leaves uncategorised have? Examples: Matcha Sachets, Matcha Tin 30g, the Fazaa mugs, croissants, 'Logo,Pickup,Packaging'. Should 'Reverse INV 58005' be a product at all, or a correction on a customer's month?
6. Do you still need the 'B2B Sales' total net sales per line now that the 'B2B' sheet has monthly sales? Or should lines also carry monthly net sales from now on?
7. Are near-duplicate items different products or the same one? Examples: 'HOT LID 12 OZ' vs 'Hot Lid 12 oz - VOX CINEMA', and the several Ethiopian 1 KG variants.

**verification**: 1. Schema and import: Python sqlite3 in memory, migrations 0001-0005 plus 0008, build() run twice against the real workbook. All checks match the workbook's cached totals, including every monthly grand total. Script: /tmp/claude-0/s/458883771681/scratchpad/b2bv/verify.py.
2. `npx vitest run worker/wh/b2b-calc.test.ts`: 16 tests passed, written before the calc. They cover the N/AB/O/AC/AD formulas, the grand totals, the zero guard, negatives, reconcile with the real 397-unit gap, latestMonth, and lineTable with real B2B Sales rows, including the P37 fix.
3. `npx vue-tsc --noEmit` exits 0 with no errors at all (so none in wh/b2b or warehouse/b2b/).
4. Route integration run (esbuild bundle plus node:sqlite fake D1) covered every route, validation and audit logging. Script: /tmp/claude-0/s/458883771681/scratchpad/b2bv/routes.ts.
5. The export was run against the API on the imported data. Script: /tmp/claude-0/s/458883771681/scratchpad/b2bv/exp.ts.

I did not run wrangler, did not commit, and did not open a browser.

For the integrator:
- Mount worker/wh/b2b.ts at /api/warehouse/b2b.
- The tab is B2BSales.vue, labelled 'B2B sales'.
- The export is `sheets` from src/departments/warehouse/b2b/export.ts.
- The import is scripts/wh_import/b2b.py build().

Routes: GET / (optional ?year=YYYY): one year's data: year, years with data, latest month overall and in the year, customers, products, customer_months, product_months, lines, line_months. With no year it picks the latest year that has data.; POST /customers {name, erp_name?}: add a customer. A blank ERP name defaults to the name; a duplicate returns 409.; PATCH /customers/:id {name?, erp_name?, active?}: rename a customer, change its ERP name, or remove / put back. The log records old and new values.; POST /products {name, erp_name?, category?}: add a product.; PATCH /products/:id {name?, erp_name?, category?, active?}: edit a product, remove it or put it back.; PUT /customers/:id/months/:month {qty, net_sales, note}: upsert a customer's month ('B2B' customer block). Qty must be a whole number; negatives are allowed. All fields blank deletes the month. The log records old and new values.; PUT /products/:id/months/:month {qty, net_sales, note}: the same for the product block.; POST /lines {year, customer_id, product_id, total_sales?, sales_through?}: add a customer x product line ('B2B Sales'). Duplicates return 409; an unknown customer or product returns 404.; PATCH /lines/:id {total_sales?, sales_through?}: edit a line's period net sales and the date it covers up to. The date must fall in the line's year.; DELETE /lines/:id: delete a line and its monthly quantities. The log keeps everything that was deleted.; PUT /lines/:id/months/:month {qty}: set a line's quantity for one month. The month must be in the line's year; a blank qty deletes the month.

## Capacity, In & out, (modal opened from Capacity, not a tab)
**import_summary**: scripts/wh_import/flow.py build(wb_f, wb_v) produces 67 statements and is idempotent: it deletes month 2026-11 from wh_flow_monthly and wh_flow_staffing and week 2026-11-15 from wh_capacity_weekly, then inserts them again. It also INSERT OR IGNOREs the new warehouses and UPDATEs their flags, area and capacity.

IN & OUT, month 2026-11 (from the A1 title 'NOV 2026'):
- 10 wh_flow_monthly rows from rows 4-13: C, D, E, F, G, I, J, K.
- Served branches (merged per region) are kept on the region's first warehouse: Al-Sulay 51, Jeddah WH 22, Tabuk 10, Khobar 6, Khamis 11.
- Text cells go into `note`: D6 'as order' gives Maintenance a blank daily delivery and the note 'Daily delivery: as order'. C7 'Avg 7daily' gives Event the note 'Served branches: Avg 7daily'.
- 1 wh_flow_staffing row: B24 18 workers, B25 12 helpers, F24 8 h, D31 4 h receiving, D32 4 h picking, C39 target 60, and the typed G14 1.47 and K14 1.51.

Capacity: 'Week3 NOV 2026' is stored as Sunday 2026-11-15. 1 Nov 2026 is a Sunday, so week 1 is 1-7 Nov and week 3 is 15-21 Nov. That gives 11 wh_capacity_weekly rows (stock from column E, capacity copied from column D), and area/capacity/in_capacity are set on wh_warehouses.

Name mapping (sheet name -> app wh_warehouses name):
- 'Al-Sulaiy Operations WH' -> existing 'Al-Sulay Operations WH'
- 'Riyadh Production WH', 'Jeddah WH', 'Jeddah New WH', 'Madinah WH', 'Tabuk WH', 'Buraydah WH', 'Khobar WH', 'Khamis Mushait WH' -> existing rows of the same name
- New Central warehouses, counts_mugs=0 and ships=0: 'Riyadh Maintenance WH' (IN & OUT only, sort 12), 'Event' (IN & OUT only, 13), 'Riyadh Maintenance WH 1' (capacity only, 14), 'Riyadh Maintenance WH 2' (capacity only, 15), 'Riyadh New WH' (capacity only, 16)
- Region 'Central (Riyadh)' -> 'Central'; the other regions are unchanged.

Resulting report lists:
- IN & OUT: Al-Sulay, Production, Maintenance, Event, Jeddah WH, Madinah, Tabuk, Buraydah, Khobar, Khamis.
- Capacity: Al-Sulay, Production, Maintenance 1, Maintenance 2, Riyadh New, Madinah, Jeddah New, Tabuk, Buraydah, Khobar, Khamis.

Not imported:
- Totals, net, x30 and all productivity cells, which are recalculated.
- The typed stale actuals B39/B40, which are replaced by the live formulas.
- Columns F/G of the capacity sheet, which are recalculated.

Master area and capacity for Week 3 Nov 2026 are also seeded by the migration itself, so the Capacity screen works before the import is run.

**checks**: Every comparison below is an import figure against the workbook's cached value, taken from a real run on an in-memory SQLite database.

IN & OUT matches:
- OUT cartons 3817 = E14 3817
- IN cartons 5115 = F14 5115
- OUT pallets 159 = I14 159
- IN pallets 210 = J14 210
- net cartons monthly 38940 = H15 38940
- served branches sum 100 = typed C14 100
- warehouse cartons/hour 62.0277… = B19 62.0277…

Known difference: daily deliveries add up to 52, while D14 is typed as 50.

Capacity, week 2026-11-15, 11 rows, all matching:
- area 10700 = C14
- capacity 7340 = D14
- stock 6902 = E14
- utilisation 0.940327 = F14

Known difference: spare pallets come to 438, while the sheet's G14 shows -222 because its gap signs are mixed.

These checks are asserted in /tmp/claude-0/s/458883771681/scratchpad/flowv/check.py.

**deviations_from_excel**: 1. Gap (Capacity G): the sheet used E-D for most rows but D-E for Madinah and Jeddah New, so its total G14 was -222. The app shows 'Spare pallets' = capacity - stock for every row, negative when over capacity. The correct total is 438.
2. Capacity totals and overall utilization only count warehouses with stock entered for that week. In the Excel every row was always filled.
3. Each weekly row keeps the capacity the warehouse had when its stock was saved, so past weeks don't change when the master changes. Saving a week's stock again picks up the current capacity.
4. Totals row D14 (daily deliveries) is now a SUM (52), not the typed 50. C14 (served branches) is a SUM, which equals the typed 100.
5. Productivity Performance (rows 39-41) uses the live formulas instead of the typed stale actuals 101.86 and 60.64:
   - only picking = B18 = 106.03, 176.7% of target
   - warehouse workers = B19 = 62.03, 103.4% of target
   - average = 84.03, 140.0% of target (the Excel showed 81.25 and 135.4%)
6. E33 (typed 144) is now workers x (receiving + picking hours). D33 (typed 8) is now receiving + picking hours.
7. All divisions return blank instead of #DIV/0! when the divisor is 0.
8. Unchanged but disclosed:
   - Monthly is still x30 (DAYS_PER_MONTH).
   - The network row (H26 = 53.12) still counts OUT cartons twice, as in the sheet, with a note on screen.
   - Both the F24 and F25 shift hours use a single 'Productive hours a shift' value (both are 8 in the sheet).
9. The typed 'Cartons %' / 'Pallets %' (G, K, G14, K14) are stored and shown as entered, because they match no ratio in the row. They are not recalculated.
10. Served branches are kept per warehouse (the region's value sits on its first warehouse) instead of one merged cell per region.
11. Warehouses are ordered by region in the sheet's order (Central, Western, Northern, Eastern, Southern), then by the app's sort_order. Inside a region this can differ a little from the Excel, e.g. Buraydah comes before Tabuk and Jeddah New before Madinah.
12. Screens (Capacity, Warehouses and In & out) import NumCell from ../finance/NumCell.vue, which belongs to the finance module, instead of duplicating it. The integrator may want to move it to src/components.

**open_questions_for_department**: 1. What do the typed 'Cartons %' and 'Pallets %' columns (and 147% / 151% in the totals) mean? They are not IN/OUT (for Al-Sulaiy, 1650/1000 = 165% but the sheet says 171%). If they should be IN/OUT, the app can calculate them.
2. Is 'Riyadh Maintenance WH' on the IN & OUT sheet the two capacity warehouses 'Riyadh Maintenance WH 1' and 'WH 2' together? Should IN & OUT be entered separately for 1 and 2?
3. Is 'Riyadh New WH' (capacity) the same place as the app's existing 'Riyadh WH' (mug counts)? Is 'Jeddah WH' (IN & OUT) the same as 'Jeddah New WH' (capacity)? They are separate records for now.
4. Should 'Event' be treated as a warehouse? What does 'Avg 7daily' in its Served Branches cell mean?
5. Daily deliveries add up to 52, but the sheet's total says 50. Which is right? What does 'as order' mean for Maintenance, and should it count as 0?
6. Monthly = daily x 30. Should it use the real or working days of the month instead?
7. Should the 'Total network' figure be 37.2 (B20, OUT counted once) or 53.1 (H26, OUT counted twice for helpers)?
8. Were B39 = 101.86 and B40 = 60.64 from an earlier month? The app now uses the live figures. Is 'Receiving + Putaway' meant to be B19 (which also includes picking) or the receiving-only 71.0?
9. Are there utilization thresholds to highlight (e.g. above 95% as warning)? Today only over 100% shows red.
10. Should served branches come from the No. of Branches sheet instead of being typed here?

**verification**: 1. Schema and import:
   - Migrations 0001-0005 plus 0009 ran in in-memory SQLite, then the real build() SQL ran twice to check it is idempotent. All the asserted checks matched (OUT/IN cartons and pallets, monthly net, branches, warehouse cph, area, capacity, stock, utilisation).
   - A Monday week key is rejected by the CHECK constraint.
   - All migrations 0001-0009 also apply together in order without conflict.
   - The route upsert SQL (flow monthly with 12 binds, staffing with 10, capacity weekly, warehouse insert RETURNING) ran against that schema, including running each one twice.
2. `npx vitest run worker/wh/flow-calc.test.ts`: 18 tests pass. They were written first and failed before flow-calc.ts existed.
3. `npx vue-tsc --noEmit`: no errors in wh/flow or warehouse/flow/, and no errors in the whole project at the time of the run.
4. Not done: wrangler, the dev server and the browser were not run, as instructed. The routes are not registered yet; the integrator mounts flow.ts at /api/warehouse/flow, adds the 'Capacity' and 'In & out' tabs, and adds flow/export.ts sheets(month) to the warehouse export.

Routes: GET /warehouses: lists every warehouse with its area_m2, capacity_pallets and the in_capacity / in_flow report flags.; POST /warehouses: adds a warehouse {name, region (one of the 5 regions), area_m2?, capacity_pallets?, in_capacity?, in_flow?} with counts_mugs=0 and ships=0. Logged as create/warehouse.; PATCH /warehouses/:id: changes area_m2, capacity_pallets, in_capacity or in_flow (partial). Logged as update/warehouse with old and new values for each changed field.; GET /capacity?week=YYYY-MM-DD (must be a Sunday): one week's capacity report. Without a week it uses the latest week that has data. Returns {week, latest, weeks[], warehouses (in_capacity, or holding a row that week), rows}.; PUT /capacity/:week/:warehouse {stock_pallets}: upserts the week's actual pallets and copies in the warehouse's current capacity. A blank value deletes the row. Logged create/update/delete capacity_week with old and new stock (and old and new capacity when it changed).; GET /inout?month=YYYY-MM: one month of daily IN & OUT. Without a month it uses the latest month that has data. Returns {month, latest, months[], warehouses (in_flow, or holding a row that month), rows, staffing}. Staffing is the latest row up to that month; the typed total % values are only returned for their own month.; PUT /inout/:month/:warehouse {served_branches, daily_deliveries, out_cartons, in_cartons, out_pallets, in_pallets, cartons_pct, pallets_pct, note}: upserts the whole row. If every field is blank the row is deleted. Logged create/update/delete flow_month with a per-field old/new diff.; PUT /staffing/:month {wh_workers, helpers, shift_hours, receiving_hours, picking_hours, target_cph, cartons_pct_total?, pallets_pct_total?}: upserts the month's staffing. Logged create/update flow_staffing with a per-field old/new diff.

## Dead stock
**import_summary**: scripts/wh_import/deadstock.py build(wb_f, wb_v) reads the month from the B1 title ('December 2026' becomes 2026-12). It deletes that month from wh_deadstock_actions, wh_deadstock_buckets and wh_deadstock_months, so it can be run again safely, and produces 29 statements in total. The month row comes from O27, O28, O29, O31, O32, O33 and O36. O35 'Items Pending Disposal Approval' holds '#VALUE!' and is imported as NULL. The 5 expiry buckets come from J27:M31 with their from/to days. The 20 recovery lines come from B41:K63: the group is taken from the header row above (the 4 groups map to return_sell, transfer, internal and expected), the basis from column K ('Full stock' becomes full, 'Expected consumption' becomes expected), and every line is imported as 'pending' because the sheet has no status. Derived figures (O30, O34, J line values, subtotals, J64, J65) are not stored. The script touches no other module's tables.

**checks**: Every check matches the workbook's cached values (asserted in the scratchpad verifier):
- Recoverable: 1,560,462.76, the same as O30.
- List quantity: 218,002, the same as H64.
- List value: 1,554,302.76, the same as J64.
- Group values: return_sell 1,035,314.36 (J40), transfer 351,640 (J48), internal 43,718.4 (J52) and expected 123,630 (J58), all matching.
- Check: -6,160, the same as J65.
- Space freed: 0.75919050013, the same as O34.
- Bucket sum: 658,429.
- Counts: 20 lines and 5 buckets.
- The raw pending-disposal cell is '#VALUE!', so it was imported as NULL.

**deviations_from_excel**: 1. Percentages and the % of space freed show as blank when the total or the pallet count is missing or 0. The sheet's IFERROR showed 0.
2. Recoverable is computed as total minus write-off and only shown when both are entered. Nothing derived is stored, and the cards read numbers directly instead of parsing the 'SAR 3,842,449' text.
3. O35 'Items pending disposal approval' was broken (#VALUE!) and is imported as blank. It is now a plain whole-number input.
4. New: a status per recovery line (pending, done, written off), as the brief asks. Imported lines start as pending. The total row also shows the value done and the value written off.
5. New: a check comparing the bucket total with value at risk. In December the buckets total 658,429 against a value at risk of 2,527,947. The sheet has no such check, and the old 'No expiry date (packaging / cups)' bucket of 2,231,352 is missing from the current table.
6. The charts are built from the data, not from literal values. The stale chart copies in the sheet (the older 1,998,303 / 2,886,941 split and the old buckets) are not imported.
7. The group label 'Transfer to Iraq & Consumption' is shown as 'Transfer & consumption', as the brief names it. Item names and actions are kept as typed, including typos such as 'Ambere' and 'Balsamic Cream, l', and Pistachio Cream appears 3 times, as in the sheet.
8. New: 'Copy buckets and lines from <earlier month>' for starting a new month. The sheet was overwritten in place each month.

**open_questions_for_department**: 1. Could they share the underlying list of 58 dead-stock lines (item, qty, cost, expiry date, pallets, recoverable or write-off)? With it, the total, value at risk and buckets could be calculated instead of typed.
2. The expiry buckets add up to 658,429 but value at risk is 2,527,947. Is the 'No expiry date (packaging / cups)' bucket of about 2.23M still meant to be included?
3. The recoverable list is 6,160 SAR short of total minus write-off. Which line is missing or mispriced?
4. Pistachio Cream 5Kg appears three times (4,210 to sell, plus 640 and 1,350 to transfer). Is that one stock split three ways, or is it counted twice?
5. Should 'Dispose' items under Expected consumption, such as Bergamot Tea at 12,420, count as recoverable?
6. What should 'Items pending disposal approval' count, and where does that number come from?
7. Do they want the pending / done / written off status per line, and should done or written-off lines carry over when a new month is started?
8. Was there a November snapshot (the old chart values), and in which month should it go?

**verification**: 1. Schema and import: a Python script at /tmp/claude-0/s/458883771681/scratchpad/verify_ds.py builds an in-memory sqlite3 database from migrations 0001-0005 plus 0010. It runs build() against the real workbook twice to confirm the import can be repeated, then asserts that every check matches the workbook's cached totals. Result: OK.
   - The same script ran the route SQL: the months union, the copy-into-new-month inserts, the empty-month count using ?1 and the sort_order subselect insert with RETURNING.
   - It also confirmed that the CHECK constraints reject a bad month, a bad status and from_days greater than to_days.
2. `npx vitest run worker/wh/deadstock-calc.test.ts`: 10 tests passed. The tests were written first and failed before the calc file existed. They use the real December figures: O30, the F5/J5/N5 %s, O34, J41, the group subtotals H40-H58 and J40-J58, H64 and J64, and J65 = -6,160.
3. `npx vue-tsc --noEmit | grep -E "wh/deadstock|warehouse/deadstock/"` shows no errors; tsconfig includes both src and worker.

Not done, as instructed: no wrangler, no dev server and no browser check. The integrator still needs to:
- mount worker/wh/deadstock.ts at /api/warehouse/deadstock;
- add a 'Dead stock' tab using DeadStock.vue;
- register the module's sheets() export.

Routes: GET / (?month=YYYY-MM optional) — one month's headline figures, expiry buckets and recovery lines, plus every month that has data; without ?month it returns the latest month with data; PUT /months/:month — save one or more headline figures (total, value at risk, write-off, stock lines, pallets, pallets freed, pending disposal items, written-off completed) and the note; logs old and new values; POST /copy {month} — start an empty month from the latest earlier month's buckets and recovery lines (409 if the month already has any); logs the source month and counts; POST /buckets {month,label,from_days,to_days,value} — add an expiry bucket (label must be unique within the month); PATCH /buckets/:id — edit a bucket; logs old and new values; DELETE /buckets/:id — delete a bucket; logs the deleted row; POST /actions {month,grp,item,action,qty,unit_price,basis,status,note} — add a recovery line; PATCH /actions/:id — edit a recovery line or change only its status; logs old and new values; DELETE /actions/:id — delete a recovery line; logs the deleted row

## Inventory, ABC
**import_summary**: scripts/wh_import/inventory.py, build(wb_f, wb_v), reads 'Inventory Count ' rows 8 to 524. The month comes from the title date, '30-11-2026' becoming 2026-11. It imports:
- 517 items into wh_items, upserted by code, with the name trimmed and only the English part kept;
- 517 average costs into wh_inv_costs;
- 1,249 location quantities above 0 into wh_inv_counts.

It skips the formula columns F/H/J/L/N/P/Q, the totals rows 5 and 6, and the scratch row 525. It is idempotent: it deletes month 2026-11's counts and costs before inserting, and upserts items. It produces 2,285 statements.

I checked it in an in-memory sqlite: migrations 0001 to 0005 plus 0011, foreign keys ON, import run twice. All checks matched the workbook's cached values:
- Grand total 48,540,804.98 from the imported rows, equal to the Excel's 'Inventory Count '!Q6 and 'Items Classification'!F2, and to the database's SUM(qty*avg_cost).
- Value per location:

| Location | Value |
|---|---|
| Main Riyadh | 14,266,659.45 |
| Riyadh Production | 23,340,673.73 |
| Jeddah & Madinah | 7,986,467.46 |
| Khobar | 1,152,603.45 |
| Khamis | 1,262,949.68 |
| Buraydah & Tabuk | 531,451.21 |

- ABC class counts A 69, B 109, C 339, matching the Excel's column J.

The TypeScript abc()/abcSummary() on the same 517 items also gives A 69 worth 38,750,614.78 (79.83%), B 109 worth 7,343,072.95 and C 339 worth 2,447,117.25, the same as the spec. Location shares come to 29.39, 48.08, 16.45, 2.37, 2.60 and 1.09%.

**checks**: {"month": "2026-11", "items": 517, "quantities": 1249, "grand_total": 48540804.98, "excel_grand_total": 48540804.98, "excel_abc_total": 48540804.98, "value Main Riyadh": 14266659.45, "value Riyadh Production": 23340673.73, "value Jeddah & Madinah": 7986467.46, "value Khobar": 1152603.45, "value Khamis": 1262949.68, "value Buraydah & Tabuk": 531451.21, "excel value <each location>": "identical to the values above", "class A/B/C": "69/109/339", "excel class A/B/C": "69/109/339"}

**deviations_from_excel**: 1. Only inputs are stored: code, name, unit, the month's average cost and qty per location. Values, totals, shares, cumulative and class are worked out in worker/wh/inventory-calc.ts. Items Classification D and E are no longer separate pasted copies; that view is computed from the count, so it cannot go stale.
2. Zero guard: with a total value of 0 the Excel shows #DIV/0!. The app shows blank percentages and puts every item in class C. It keeps the Excel's definitions otherwise: SUMIF '>=' cumulative, so tied items share the higher cumulative; class C from 0.95, B from 0.80, else A; zero-value items land in C.
3. Each item's total value is total qty × cost, as Items Classification F does. Location values are qty × cost per location, as Inventory Count F/H/J… do.
4. Names are cleaned: trimmed, single-spaced, and the Arabic after a slash removed, because the app is English only (21 names). For example, 'Hot Mug – Black / كوب ساخن – أسود' becomes 'Hot Mug – Black'. Typos such as 'WINETR' are kept as typed.
5. Quantities of 0 are not stored; a missing row means 0. An item is part of a month when it has a cost row, and cost 0 is allowed.
6. Location names are tidied: 'jeddah &MADINA' becomes 'Jeddah & Madinah', 'Khoubar' becomes 'Khobar'; 'Main Riyadh', 'Riyadh Production', 'Khamis' and 'Buraydah & Tabuk' are unchanged.
7. The scratch row 525 (=x397/12) is not imported. The misleading header 'Top Amount 30 Items' is not copied.
8. The upload reader only accepts a sheet whose header row has 'New SKU' or 'Code' in column A and 'Average Cost' in column D. This stops the 'Items Classification' sheet (stock on hand in D) from being read as a count if someone uploads the whole workbook. That sheet comes first in their workbook and would otherwise have been read silently as a total of 113M.
9. Units are limited to the six the workbook uses: PCS, KG, SRV, LIT, ROL, PK.
10. The ABC screen has no line chart: the stacked class bar plus the Pareto table keep it to one rich moment.

**open_questions_for_department**: 1. Which warehouses make up each count column? 'Main Riyadh' could be Riyadh WH and/or Al-Sulay Operations WH. 'Jeddah & Madinah' could be Jeddah, Jeddah Old, Jeddah New and/or Madinah. 'Buraydah & Tabuk' covers two warehouses. Until confirmed, the locations are kept as the sheet's 6 columns, with no link to wh_warehouses.
2. Ten items have an average cost of 0, for example PK01030063 HOT COOKIES BOX SLEEVE with 494,000 PCS. They are valued at 0 and forced into class C. Is that intended, or are the costs missing?
3. Should the ABC thresholds stay at 80% and 95%? Should 'Top 30 items' mean anything, as the header suggests?
4. Does the count come from the ERP export in this same layout? If the ERP file looks different, the reader may need a mapping.
5. Should the ABC view take one combined count for all locations, as it does today, or also one per location?

**verification**: 1. Schema and import: /tmp/claude-0/s/458883771681/scratchpad/invchk/verify.py, run with python3 -I from /tmp.
   - Ran migrations 0001 to 0005 and 0011 in in-memory sqlite with foreign keys ON, then ran build() twice against the real workbook. All checks equal the Excel's cached totals, and the database SUM(qty*avg_cost) is 48,540,804.98.
   - Ran the route's json_each upsert and insert SQL against that schema for another month, including a name with an apostrophe. The total matched and avg_cost is stored as real.
   - CHECK and foreign key rejections confirmed: lowercase code, unknown unit, month 2026-13, qty 0, and a count without a cost row.
2. `npx vitest run worker/wh/inventory-calc.test.ts`: 20 tests pass, covering cleanName, category, itemLine, countTotals, abc (thresholds, order independence, SUMIF ties, zero values, zero total), abcSummary, checkItem and parseCountSheet.
3. `npx vue-tsc --noEmit` exits 0 for the whole project, so nothing in my files.
4. Extra checks in Node with exceljs:
   - The browser reader logic on the real workbook reads 'Inventory Count ' as 517 items totalling 48,540,804.98 with no errors, and now rejects 'Items Classification' and other sheets.
   - The template generator (sheet.ts, with document stubbed) builds the Excel layout: title A1:Q4, header row 7, E6=SUM(F8:F524), E5=IF(Q6=0,0,E6/Q6), Q6=E6+G6+…, F8=E8*D8, Q8=SUM(E8,G8,…).
   - Filling the template with the November quantities and reading it back gives 517 items and 48,540,804.98. A corrupt file gives a plain error.

Not done, as instructed: no wrangler, no git commit. Routes, tabs and the export still need registering by the integrator: mount worker/wh/inventory.ts at /api/warehouse/inventory, add the tabs 'Inventory' (Inventory.vue) and 'ABC' (ABC.vue), and use sheets() from inventory/export.ts. The export gives three sheets: Inventory Count, Items Classification and Stock by location.

Routes: GET /count?month=YYYY-MM: one month's count. With no month it returns the latest month that has a count. Returns {month, latest, months[], locations[], items[{id, code, name, unit, avg_cost, qty[] in location order}]}. Both screens and the export use it.; POST /count/:month: saves a whole month from an upload, body {items:[{code, name, unit, avg_cost, qty[6]}]}, at most 5000 items. Every line is checked with checkItem and duplicate codes are rejected; if anything fails it returns a 400 listing the first 5 problems. Items are upserted by code, so name and unit follow the upload. The month's costs and counts are replaced in one D1 batch (a single transaction). Rows are sent as JSON and read with json_each in chunks of 500, so a 517-item month takes about 6 statements. Writes one audit entry 'create' or 'replace' / inventory_count with the item count, quantity rows, total value, value per location, new item codes, name or unit changes (old and new), and the old month's summary.; PUT /count/:month/items/:id: one item's month, body {avg_cost, qty[6]}. Adds the item to the month if it is not there yet. Logs 'update' or 'create' / inventory_item with old and new values for each field that changed (average cost and each location's qty).; DELETE /count/:month: removes a month's count, for an upload saved under the wrong month. Returns 404 if the month has no count. Logs 'delete' / inventory_count with the old summary.

## Branches
**import_summary**: scripts/wh_import/branches.py build(wb_f, wb_v) returns 114 upsert statements: INSERT ... ON CONFLICT(name) DO UPDATE. Running it again gives the same result, keeps row ids and leaves branches added in the app alone.

How the three lists are merged:
- 'No. of Branches' is the base: 110 names, each given the region of its block and trimmed (so 'Mec-Jabal Alnour ' loses its trailing space).
- 'Branch & Area Management' (92 rows) adds the area manager and the ROM. The ROM text cell is split into name, phone (+966 plus 9 digits) and email. Northern becomes North and Southern becomes South. '( CLOSED )' in a name sets status = closed.
- Hidden 'Sheet1' (97 rows; the empty merged A2:A49 is treated as Riyadh) adds its spellings as aliases and supplies the Western city (Jeddah, Makkah, Taif or Madina).
- Six Western branches that are not on Sheet1 get their city from the typed D74:D77 split.
- Names are matched by a normalised spelling (upper case, '(CLOSED)' removed, punctuation turned into spaces), then by an explicit ALIASES map of 64 entries. Every other spelling is stored in aliases (a JSON array).

Result: 114 branches, 111 open and 3 closed (Saudi Investment Bank = SAIB BANK, Al Rajhi Bank, Almarai). 12 area managers and 5 ROMs; the branch counts per area manager are the same as in the spec.

Four names were not on 'No. of Branches' and were added as their own branches, each with a note saying where it came from:
- Riyadh Boulevard (from Branch & Area Management)
- Sasco Palm (from Branch & Area Management)
- Almarai, closed (from Branch & Area Management)
- Abha Sky (South, from Sheet1 only)

22 names are not on 'Branch & Area Management', so they have no area manager or ROM: Riyadh Remal 2, STC, PADEL UP, Event, ADNOC ST, KKIA, Kho-Rakkah-King Faisal, Jeddah Asfan, Waly Al Ahd 1 Makkah, Zaidi Makkah, Waly Al Ahd 2 Makkah, Taif Alshifa Transit, Madina Haram, Jed-Northern Ubhor, Mec-Nawariyah B, Mec-Jabal Alnour, Mec-Haram 2, Hafar Albatin, Tabuk Seven, Abha Soudah, Abha Seven, Abha Sky.

17 names are not on Sheet1: STC, PADEL UP, Saudi Investment Bank, Al Rajhi Bank, Event, ADNOC ST, KKIA, Kho-Rakkah-King Faisal, Madina Haram, Al Haram Makkah, Jed-Northern Ubhor, the three Mec-* branches, Riyadh Boulevard, Sasco Palm and Almarai.

No branch has a different region on two lists.

Nine matches are guesses the department should confirm: AL AHSA-2 = AlAhsa Mubarraz, TAIF CITY = Al Taif, MAKKAH HARAM = Al Haram Makkah, RIYADH THUMAMAH = Thumama Qurtubah, AL KHARJ CITY = Al Kharj 2, SAFA = Safa 2, SHIFA-1 = Al Shifa, SAKAKA/Sakaka = Skaka Eliane Avenue, and Sheet1 'Najran' = Najran King Saud.

Running `python3 -I scripts/wh_import/branches.py <xlsx>` prints the statement count, each check next to the workbook's cached value, and these match and unmatched lists.

**checks**: Every check matches the workbook's cached value:
- 'No. of Branches'!B59 Total Riyadh: 55
- B67 Eastern: 7
- B96 Western: 28
- B107 North: 10
- B118 South: 10
- B119 Grand Total: 110
- 'Branch & Area Management'!B94 SUBTOTAL(103): 92
- Sheet1 names: 97
- Western cities against the typed note D74:D77: Jeddah 11, Makkah 10, Taif 3, Madina 4
- Branches in the master: 114, of which 3 closed

**deviations_from_excel**: 1. The app's region counts and grand total count only open branches, so they come out at 111, not the sheet's 110. The sheet's COUNTA counted every name, including SAIB and Al Rajhi, which the other sheet marks as closed. Closed branches stay listed, and the strip and export show them separately.
2. The four branches that appear only on the other two lists (Riyadh Boulevard, Sasco Palm, Almarai and Abha Sky) are part of the master, so the app has 114 branches rather than three lists of 110, 92 and 97.
3. Counts are computed from the list (no hardcoded COUNTA ranges), so a new branch is always counted.
4. 'Closed' is a status field with an optional closed-on date, not text in the name. '( CLOSED )' is removed from the stored name.
5. The ROM cell is split into separate name, phone and email fields, and phones are stored in one form (+9665XXXXXXXX).
6. Region names follow 'No. of Branches' (North and South, not Northern and Southern).
7. Western cities are stored on each branch instead of in a typed note, and the counts match the note.
8. City is left blank outside the Western region, because the workbook gives no city split there.
9. This is reference data, so there is no prev/next period navigation. In the export, the month chosen in the dialog does not change the content. The export has two sheets laid out like the originals: 'No. of Branches' (region blocks with totals, the grand total, then the closed branches) and 'Branch & Area Management' (every column plus a count row).

**open_questions_for_department**: 1. Should STC, PADEL UP, Event, ADNOC ST, KKIA, Saudi Investment Bank and Al Rajhi Bank be counted as branches? They look like sites or events rather than stores. Should they be closed, or marked as a different kind?
2. Are Saudi Investment Bank, Al Rajhi Bank and Almarai closed, and on what date? The 'No. of Branches' sheet still counts the first two.
3. Please confirm these matches: AL AHSA-2 = AlAhsa Mubarraz; TAIF CITY = Al Taif; MAKKAH HARAM = Al Haram Makkah (or Mec-Haram 2?); RIYADH THUMAMAH = Thumama Qurtubah; AL KHARJ CITY = Al Kharj 2; SAFA = Safa 2; SHIFA-1 = Al Shifa; SAKAKA = Skaka Eliane Avenue; and Sheet1 'Najran' = Najran King Saud.
4. Are Riyadh Boulevard, Sasco Palm and Abha Sky real open branches? They are missing from 'No. of Branches'.
5. Who are the area manager and ROM for the 22 branches that are not on 'Branch & Area Management' (for example Riyadh Remal 2, the Mec-* branches, Madina Haram, Hafar Albatin, Tabuk Seven, Abha Soudah and Abha Seven)?
6. Should Hafar Albatin stay in North, as the sheet has it, or move to Eastern?
7. Is it right that FAHAD ALOTEBE is both an area manager (Signature) and a ROM, and NASEER MOHAMMAD is both an area manager (Tabuk and Sakaka) and a ROM?
8. Do they want opening dates, so the app can count 'branches open in month M' for the cost-per-branch figure on Logistics vs. Sales?

**verification**: 1. Schema and import: in an in-memory sqlite3 database I ran migrations 0001-0005 plus 0012, then the build() SQL from the real workbook twice. The second run gave the same result, with 114 rows. The checks above match the workbook's cached B59/B67/B96/B107/B118/B119 values and 'Branch & Area Management'!A94.
   - The routes' SQL ran against that schema: the GET region ORDER BY, the INSERT ... RETURNING with sort_order, and the UPDATE ... RETURNING.
   - The CHECK constraints reject a bad region (for example 'Central'), a closed_on date on an open branch, and a name that is already used in different letter case (COLLATE NOCASE).
   - The script is /tmp/claude-0/s/458883771681/scratchpad/br/verify.py.
2. `npx vitest run worker/wh/branches-calc.test.ts` passes all 11 tests (normName, regionCounts, filterBranches, cleanPhone, aliasList, findClash). The tests were written before the calc file.
3. `npx vue-tsc --noEmit` shows 0 errors in the whole project, including my files.

I did not run wrangler, did not commit, and edited no files outside my list. The integrator still needs to mount worker/wh/branches.ts at /api/warehouse/branches, add the Branches tab (Branches.vue), and add branches/export.ts sheets() to the warehouse export.

Note: AUTOINCREMENT ids move forward on each re-import upsert. This is harmless, because existing rows keep their ids.

Routes: GET / : every branch, open and closed, in region order (Riyadh, Eastern, Western, North, South), then the sheet's order. Aliases come back as an array.; POST / : adds a branch with name, region, city, area_manager, rom_name, rom_phone, rom_email, status, closed_on, aliases and note. All fields are validated: region must be one of the five, the phone is normalised to +966..., the email format is checked, and the date must be YYYY-MM-DD. Returns 409 if another branch already uses the name or one of its other spellings. Logged as 'create branch' with all values.; PATCH /:id : edits a branch, and also closes or reopens it by changing status and closed_on. Reopening clears closed_on. Fields not sent keep their stored values. Logged as 'update', 'close' or 'reopen', with each changed field's old and new value. Nothing is written if nothing changed.
