#!/usr/bin/env python3
"""'Warehouse Daily IN & OUT' and 'Warehouse Capacity & Utilizatio' sheets -> wh_flow_monthly, wh_flow_staffing,
wh_capacity_weekly, and area / capacity / report flags on wh_warehouses.

build(wb_f, wb_v) returns (sql, checks). The IN & OUT sheet holds one month (from its title, NOV 2026) and the
capacity sheet one week (Week3 NOV 2026 = the third Sunday-to-Saturday week of the month, starting Sunday 15 Nov 2026).
That month's and that week's rows are deleted first, so running it again gives the same result.
Net, totals, x30, cartons per hour, utilization and gap are worked out by the app and not imported; the sheet's typed
productivity actuals (B39, B40) are not imported either, the app uses the live formulas instead.

Usage: python3 -I scripts/wh_import/flow.py workbook.xlsx
"""
import datetime
import re
import sys

FLOW_SHEET = "Warehouse Daily IN & OUT   "
CAP_SHEET = "Warehouse Capacity & Utilizatio"
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

# Sheet spelling -> app warehouse name. Names not listed are the same in both.
NAMES = {"Al-Sulaiy Operations WH": "Al-Sulay Operations WH"}
# Region headings in the sheets -> app regions.
REGIONS = {"central (riyadh)": "Central", "western": "Western", "northern": "Northern", "eastern": "Eastern", "southern": "Southern"}
NEW = {"Riyadh Maintenance WH": 12, "Event": 13, "Riyadh Maintenance WH 1": 14, "Riyadh Maintenance WH 2": 15, "Riyadh New WH": 16}


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return repr(float(v)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def number(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def wh(name):
    return f"(SELECT id FROM wh_warehouses WHERE name = {q(NAMES.get(name, name))})"


def ensure_warehouse(name, region):
    """The migration adds the warehouses the app did not have; repeated here so the import also works on its own."""
    app = NAMES.get(name, name)
    order = NEW.get(app, 99)
    return (
        "INSERT OR IGNORE INTO wh_warehouses (name, region, counts_mugs, ships, sort_order) "
        f"VALUES ({q(app)}, {q(region)}, 0, 0, {order})"
    )


def month_of(title):
    m = re.search(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(20\d\d)", clean(title).lower())
    if not m:
        raise ValueError(f"no month in title {title!r}")
    return f"{m.group(2)}-{MONTHS.index(m.group(1)) + 1:02d}"


def week_of(title):
    """'Week3 NOV 2026' -> the Sunday of the 3rd Sunday-Saturday week of November (week 1 holds the 1st)."""
    t = clean(title).lower()
    w = re.search(r"week\s*(\d)", t)
    if not w:
        raise ValueError(f"no week in title {title!r}")
    y, mo = map(int, month_of(title).split("-"))
    first = datetime.date(y, mo, 1)
    sunday = first - datetime.timedelta(days=(first.weekday() + 1) % 7)
    return (sunday + datetime.timedelta(weeks=int(w.group(1)) - 1)).isoformat()


def regions(ws, first, last):
    """Region per row from the merged column A (filled down)."""
    out, cur = {}, ""
    for r in range(first, last + 1):
        v = clean(ws.cell(r, 1).value)
        if v:
            cur = REGIONS.get(v.lower(), v)
        out[r] = cur
    return out


def build(wb_f, wb_v):
    sql = []
    checks = {}

    # ---------------- Daily IN & OUT: one month ----------------
    ws = wb_v[FLOW_SHEET]
    m = month_of(ws["A1"].value)
    reg = regions(ws, 4, 13)
    sql.append(f"DELETE FROM wh_flow_monthly WHERE month = '{m}'")
    sql.append(f"DELETE FROM wh_flow_staffing WHERE month = '{m}'")
    sums = {k: 0 for k in ("out_cartons", "in_cartons", "out_pallets", "in_pallets", "served_branches", "daily_deliveries")}
    rows = 0
    for r in range(4, 14):
        name = clean(ws.cell(r, 2).value)
        if not name:
            continue
        sql.append(ensure_warehouse(name, reg[r]))
        sql.append(f"UPDATE wh_warehouses SET in_flow = 1 WHERE id = {wh(name)}")
        # C is merged per region: the value sits on the region's first row and is kept there.
        branches, deliveries = ws.cell(r, 3).value, ws.cell(r, 4).value
        notes = []
        if branches is not None and number(branches) is None:
            notes.append(f"Served branches: {clean(branches)}")
        if deliveries is not None and number(deliveries) is None:
            notes.append(f"Daily delivery: {clean(deliveries)}")
        v = {
            "served_branches": number(branches),
            "daily_deliveries": number(deliveries),
            "out_cartons": number(ws.cell(r, 5).value),
            "in_cartons": number(ws.cell(r, 6).value),
            "cartons_pct": number(ws.cell(r, 7).value),
            "out_pallets": number(ws.cell(r, 9).value),
            "in_pallets": number(ws.cell(r, 10).value),
            "pallets_pct": number(ws.cell(r, 11).value),
        }
        cols = ", ".join(v)
        vals = ", ".join(q(x) for x in v.values())
        sql.append(
            f"INSERT INTO wh_flow_monthly (month, warehouse_id, {cols}, note) "
            f"SELECT '{m}', id, {vals}, {q('; '.join(notes))} FROM wh_warehouses WHERE name = {q(NAMES.get(name, name))}"
        )
        for k in sums:
            sums[k] += v[k] or 0
        rows += 1
    staff = {
        "wh_workers": ws["B24"].value,
        "helpers": ws["B25"].value,
        "shift_hours": ws["F24"].value,
        "receiving_hours": ws["D31"].value,
        "picking_hours": ws["D32"].value,
        "target_cph": ws["C39"].value,
        "cartons_pct_total": number(ws["G14"].value),
        "pallets_pct_total": number(ws["K14"].value),
    }
    sql.append(
        f"INSERT INTO wh_flow_staffing (month, {', '.join(staff)}) VALUES ('{m}', {', '.join(q(x) for x in staff.values())})"
    )
    checks.update(
        flow_month=m,
        flow_rows=rows,
        out_cartons=sums["out_cartons"], excel_out_cartons=ws["E14"].value,
        in_cartons=sums["in_cartons"], excel_in_cartons=ws["F14"].value,
        out_pallets=sums["out_pallets"], excel_out_pallets=ws["I14"].value,
        in_pallets=sums["in_pallets"], excel_in_pallets=ws["J14"].value,
        net_cartons_monthly=(sums["in_cartons"] - sums["out_cartons"]) * 30, excel_net_cartons_monthly=ws["H15"].value,
        served_branches=sums["served_branches"], excel_served_branches_typed=ws["C14"].value,
        daily_deliveries=sums["daily_deliveries"], excel_daily_deliveries_typed=ws["D14"].value,
        warehouse_cph=(sums["in_cartons"] + sums["out_cartons"]) / (staff["wh_workers"] * staff["shift_hours"]),
        excel_warehouse_cph=ws["B19"].value,
    )

    # ---------------- Capacity & Utilization: one week ----------------
    ws = wb_v[CAP_SHEET]
    wk = week_of(ws["A1"].value)
    reg = regions(ws, 3, 13)
    sql.append(f"DELETE FROM wh_capacity_weekly WHERE week = '{wk}'")
    cap_sum = stock_sum = area_sum = 0
    rows = 0
    for r in range(3, 14):
        name = clean(ws.cell(r, 2).value)
        if not name:
            continue
        area, capacity, stock = number(ws.cell(r, 3).value), number(ws.cell(r, 4).value), number(ws.cell(r, 5).value)
        sql.append(ensure_warehouse(name, reg[r]))
        sql.append(
            f"UPDATE wh_warehouses SET in_capacity = 1, area_m2 = {q(area)}, capacity_pallets = {q(capacity)} WHERE id = {wh(name)}"
        )
        if stock is not None:
            sql.append(
                "INSERT INTO wh_capacity_weekly (week, warehouse_id, stock_pallets, capacity_pallets) "
                f"SELECT '{wk}', id, {q(stock)}, {q(capacity)} FROM wh_warehouses WHERE name = {q(NAMES.get(name, name))}"
            )
            cap_sum += capacity or 0
            stock_sum += stock
            area_sum += area or 0
            rows += 1
    checks.update(
        capacity_week=wk,
        capacity_rows=rows,
        area_m2=area_sum, excel_area_m2=ws["C14"].value,
        capacity_pallets=cap_sum, excel_capacity_pallets=ws["D14"].value,
        stock_pallets=stock_sum, excel_stock_pallets=ws["E14"].value,
        utilisation=stock_sum / cap_sum if cap_sum else None, excel_utilisation=ws["F14"].value,
        spare_pallets=cap_sum - stock_sum, excel_gap_mixed_signs=ws["G14"].value,
    )
    return sql, checks


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    sql, checks = build(openpyxl.load_workbook(path), openpyxl.load_workbook(path, data_only=True))
    print(len(sql), "SQL statements")
    for k, v in checks.items():
        print(f"{k}: {v}")
