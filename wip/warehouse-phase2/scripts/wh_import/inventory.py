#!/usr/bin/env python3
"""'Inventory Count ' sheet -> wh_items, wh_inv_costs, wh_inv_counts; 'Items Classification' is used only to check.

build(wb_f, wb_v) returns (sql, checks). The sheet holds one month-end count; its month comes from the title date
('Physical Count All Warehouses 30-11-2026' -> 2026-11). That month's costs and counts are deleted first and items are
upserted by code, so running it again gives the same result. Imported per row 8..524: A code, B name (trimmed, English
part only), C unit, D average cost, and the six location quantities E, G, I, K, M, O (only those above 0 are stored).
The formula columns (F, H, J, L, N, P, Q), the totals rows 5-6 and the scratch row 525 are not imported.

Usage: python3 -I scripts/wh_import/inventory.py workbook.xlsx
"""
import re
import sys

COUNT_SHEET = "Inventory Count "
ABC_SHEET = "Items Classification"
FIRST_ROW = 8
QTY_COLS = [5, 7, 9, 11, 13, 15]  # E, G, I, K, M, O (1-based)
VALUE_TOTALS = [5, 7, 9, 11, 13, 15]  # row 6: E6, G6, I6, K6, M6, O6
# In the order of wh_count_locations (migration 0011).
LOCATIONS = ["Main Riyadh", "Riyadh Production", "Jeddah & Madinah", "Khobar", "Khamis", "Buraydah & Tabuk"]
UNITS = {"PCS", "KG", "SRV", "LIT", "ROL", "PK"}


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return repr(float(v)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def clean_name(s):
    """Same as cleanName in worker/wh/inventory-calc.ts: English part only, single spaces, trimmed."""
    s = re.sub(r"\s*/[^/]*[؀-ۿ].*$", "", str(s), flags=re.S)
    return re.sub(r"\s+", " ", s).strip()


def month_of(title):
    m = re.search(r"(\d{1,2})-(\d{1,2})-(20\d\d)", str(title or ""))
    if not m:
        raise ValueError(f"no date in title {title!r}")
    return f"{m.group(3)}-{int(m.group(2)):02d}"


def number(v, where):
    if v is None:
        return 0
    if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0:
        return v
    raise ValueError(f"{where}: not a number of 0 or more: {v!r}")


def abc_classes(values):
    """Same as abc() in inventory-calc.ts: SUMIF(F, ">="&F) / total, C from 95%, B from 80%."""
    total = sum(values)
    out = []
    for v in values:
        cum = sum(x for x in values if x >= v)
        p = cum / total if total else None
        out.append("C" if p is None or p >= 0.95 else "B" if p >= 0.8 else "A")
    return out


def read(ws):
    items = []
    for r in range(FIRST_ROW, ws.max_row + 1):
        code, name = ws.cell(r, 1).value, ws.cell(r, 2).value
        if code is None and name is None:
            continue
        code = str(code).strip().upper()
        unit = str(ws.cell(r, 3).value or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9][A-Z0-9-]{0,29}", code) or unit not in UNITS or not clean_name(name or ""):
            raise ValueError(f"row {r}: bad code, unit or name: {code!r} {unit!r} {name!r}")
        cost = ws.cell(r, 4).value
        if not isinstance(cost, (int, float)) or cost < 0:
            raise ValueError(f"row {r}: bad average cost {cost!r}")
        qty = [number(ws.cell(r, c).value, f"row {r} col {c}") for c in QTY_COLS]
        items.append({"row": r, "code": code, "name": clean_name(name), "unit": unit, "cost": cost, "qty": qty})
    codes = [i["code"] for i in items]
    if len(codes) != len(set(codes)):
        raise ValueError("duplicate codes in the count")
    return items


def build(wb_f, wb_v):
    ws = wb_v[COUNT_SHEET]
    m = month_of(ws.cell(1, 1).value)
    items = read(ws)
    sql = []
    for i in items:
        sql.append(
            f"INSERT INTO wh_items (code, name, unit) VALUES ({q(i['code'])}, {q(i['name'])}, {q(i['unit'])}) "
            "ON CONFLICT (code) DO UPDATE SET name = excluded.name, unit = excluded.unit"
        )
    sql.append(f"DELETE FROM wh_inv_counts WHERE month = {q(m)}")
    sql.append(f"DELETE FROM wh_inv_costs WHERE month = {q(m)}")
    item = lambda code: f"(SELECT id FROM wh_items WHERE code = {q(code)})"
    loc = lambda name: f"(SELECT id FROM wh_count_locations WHERE name = {q(name)})"
    for i in items:
        sql.append(f"INSERT INTO wh_inv_costs (month, item_id, avg_cost) VALUES ({q(m)}, {item(i['code'])}, {q(i['cost'])})")
        for k, qty in enumerate(i["qty"]):
            if qty > 0:
                sql.append(
                    f"INSERT INTO wh_inv_counts (month, item_id, location_id, qty) VALUES ({q(m)}, {item(i['code'])}, {loc(LOCATIONS[k])}, {q(qty)})"
                )

    # What the app will show, worked out from the imported inputs, next to the workbook's own cached totals.
    loc_values = [sum(i["qty"][k] * i["cost"] for i in items) for k in range(len(LOCATIONS))]
    values = [sum(i["qty"]) * i["cost"] for i in items]
    classes = abc_classes(values)
    abc_ws = wb_v[ABC_SHEET]
    excel_classes = [abc_ws.cell(r, 10).value for r in range(4, abc_ws.max_row + 1) if abc_ws.cell(r, 1).value]
    checks = {
        "month": m,
        "items": len(items),
        "quantities": sum(1 for i in items for x in i["qty"] if x > 0),
        "grand_total": round(sum(loc_values), 2),
        "excel_grand_total": round(ws.cell(6, 17).value, 2),
        "excel_abc_total": round(abc_ws.cell(2, 6).value, 2),
        **{f"value {LOCATIONS[k]}": round(v, 2) for k, v in enumerate(loc_values)},
        **{f"excel value {LOCATIONS[k]}": round(ws.cell(6, c).value, 2) for k, c in enumerate(VALUE_TOTALS)},
        **{f"class {c}": classes.count(c) for c in "ABC"},
        **{f"excel class {c}": excel_classes.count(c) for c in "ABC"},
    }
    return sql, checks


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    wb_f = openpyxl.load_workbook(path, data_only=False)
    wb_v = openpyxl.load_workbook(path, data_only=True)
    sql, checks = build(wb_f, wb_v)
    print(f"{len(sql)} SQL statements")
    for k, v in checks.items():
        print(f"  {k}: {v}")
