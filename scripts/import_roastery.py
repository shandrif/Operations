#!/usr/bin/env python3
"""Turn the Roastery's Excel files into SQL for the roastery_* tables.

Usage:
  python3 -I scripts/import_roastery.py \
      --production Roastery_Production_Template.xlsx \
      --weekly Coffee_weekly_production_batches_SOH.xlsx \
      --daily Daily_Roasting_Report.xlsx \
      --out roastery_import.sql

The SQL first empties the roastery tables, so running it again replaces the data.
It prints totals so they can be checked against the sheets.
"""
import argparse
import datetime as dt
import re
from collections import defaultdict

import openpyxl

SKIP_ROWS = ("total", "coocking record")


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def norm_code(v):
    """'FG1010014 S' and 'WP01020027 S' are the same products as without the ' S'."""
    s = clean(v).upper()
    return re.sub(r"\s+S$", "", s) if s else ""


def unit_for(name):
    n = name.lower()
    if "250" in n:
        return "pcs", 0.25
    if "ufo" in n:
        return "pcs", None  # drip bags: not counted in tons, as in the daily report
    if "cold brew" in n:
        return "L", None
    return "kg", 1.0


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(round(v, 6)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


# ---------------------------------------------------------------- production template

def read_production(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    old_to_new, rows = {}, []  # rows: (sheet, old, new, name, {date: qty}, sheet_total)
    for ws in wb.worksheets:
        hdr = 2
        date_cols = {}
        for c in ws[hdr]:
            if isinstance(c.value, dt.datetime):
                date_cols[c.column] = c.value.date()
            elif isinstance(c.value, str) and re.match(r"\d{4}-\d{2}-\d{2}", c.value):
                # June–Aug 2025 split some days into "Before inventory" / "After inventory" columns.
                date_cols[c.column] = dt.date.fromisoformat(c.value[:10])
        if not date_cols:
            continue
        first = min(date_cols)
        for c in ws[hdr]:
            if clean(c.value).upper() == "AFTER INVENTORY":
                # A column with no date, counted in the month total. It goes on the 1st of the month.
                date_cols[c.column] = min(date_cols.values()).replace(day=1)
        has_new_code = first == 7 and ws.cell(3, 3).value == "NEW CODE" or ws.cell(2, 4).value == "Items"
        name_col = 4 if has_new_code else 3
        total_col = name_col + 1
        for r in range(3, ws.max_row + 1):
            name = clean(ws.cell(r, name_col).value)
            if not name or name.lower().startswith(SKIP_ROWS) or name.upper() == "NEW CODE":
                continue
            old = norm_code(ws.cell(r, 2).value)
            new = norm_code(ws.cell(r, 3).value) if has_new_code else ""
            if old and new:
                old_to_new[old] = new
            qty = {}
            for col, d in date_cols.items():
                v = ws.cell(r, col).value
                if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0:
                    qty[d] = qty.get(d, 0) + float(v)
            total = ws.cell(r, total_col).value
            rows.append((ws.title, old, new, name, qty, total if isinstance(total, (int, float)) else None))
    return old_to_new, rows


# ---------------------------------------------------------------- weekly + stock workbook

def read_weekly(wb):
    ws = wb["Weekly"]
    year, prev, out = 2024, None, []
    for r in range(7, ws.max_row + 1):
        label = clean(ws.cell(r, 2).value)
        m = re.match(r"week\s*(\d+)", label, re.I)
        if not m:
            continue
        week = int(m.group(1))
        if prev is not None and week < prev:
            year += 1
        prev = week
        tons, rejected, planned = (ws.cell(r, c).value for c in (4, 5, 6))
        if tons is None:
            continue
        # HM weeks run Sunday to Saturday; week 1 is the week holding 1 January (Excel WEEKNUM).
        jan1 = dt.date(year, 1, 1)
        start = jan1 - dt.timedelta(days=(jan1.weekday() + 1) % 7) + dt.timedelta(weeks=week - 1)
        out.append((start, float(tons), float(planned) if planned is not None else None, int(rejected or 0)))
    return out


GREEN_KG_GROUPS = ("Espresso", "Ethiopia Drip", "Brazilian Drip")
GROUP_NAMES = {"UFO ETHIOPAN": "UFO Ethiopian", "UFO BLEND": "UFO Blend"}


def read_stock(wb):
    ws = next(s for s in wb.worksheets if isinstance(s.cell(3, 2).value, dt.datetime))
    snap = ws.cell(3, 2).value.date()
    groups = {}  # name -> dict(green_target, roasted_target, green=[...], roasted=[...], orders=[...])
    order_names = []
    current = None
    for r in range(6, ws.max_row + 1):
        if not any(clean(ws.cell(r, c).value) for c in (2, 3, 12)):
            break  # end of the table; the rows below it are summary totals
        g = clean(ws.cell(r, 2).value)
        if g:
            current = GROUP_NAMES.get(g, g)
            groups.setdefault(current, {"green_target": None, "roasted_target": None, "green": [], "roasted": [], "orders": []})
        if current is None:
            continue
        grp = groups[current]
        lot, qty, target = clean(ws.cell(r, 3).value), ws.cell(r, 4).value, ws.cell(r, 5).value
        pipeline, eta, status = clean(ws.cell(r, 9).value), ws.cell(r, 10).value, clean(ws.cell(r, 11).value)
        rname, rqty, rtarget = clean(ws.cell(r, 12).value), ws.cell(r, 13).value, ws.cell(r, 14).value
        if not lot and not rname:
            continue  # totals rows under the table
        if isinstance(target, (int, float)) and target > 0 and grp["green_target"] is None:
            grp["green_target"] = float(target)
        if isinstance(rtarget, (int, float)) and rtarget > 0 and grp["roasted_target"] is None:
            grp["roasted_target"] = float(rtarget)
        notes = []
        for t in (pipeline, status):
            m = re.search(r"(\d+)\s*CNT", t, re.I)
            if m and t is pipeline:
                supplier = re.search(r"from\s+(.+)$", t, re.I)
                day = re.search(r"arriving\s+(\d+)", t + " " + status, re.I)
                when = eta.date() if isinstance(eta, dt.datetime) else (snap.replace(day=int(day.group(1))) if day else None)
                arrived = "received" in t.lower()
                grp["orders"].append(dict(
                    description=f"{m.group(1)} container{'s' if m.group(1) != '1' else ''} {lot}".strip() if not arrived else f"{m.group(1)} container{'s' if m.group(1) != '1' else ''}",
                    supplier=supplier.group(1).strip() if supplier else "",
                    containers=float(m.group(1)),
                    eta=when,
                    status="arrived" if arrived else "on_the_way",
                    note=status if status and status != t else "",
                ))
                order_names.append(t)
            elif t and not (t is status and pipeline and re.search(r"CNT", pipeline, re.I)):
                notes.append(t)
        if lot:
            grp["green"].append(dict(name=lot, qty=float(qty) if isinstance(qty, (int, float)) else None, note="; ".join(notes)))
        if rname:
            grp["roasted"].append(dict(name=rname, qty=float(rqty) if isinstance(rqty, (int, float)) else None))
    return snap, groups


def read_days_off(path):
    ws = openpyxl.load_workbook(path, data_only=True).worksheets[0]
    dates = {c.column: c.value.date() for c in ws[3] if isinstance(c.value, dt.datetime)}
    off = set()
    for row in ws.iter_rows(min_row=4, max_row=14):
        for c in row:
            if isinstance(c.value, str) and "day off" in c.value.lower() and c.column in dates:
                off.add(dates[c.column])
    # Merged "DAY OFF" cells only keep the value in their first row, which is the case above.
    return sorted(off)


# ---------------------------------------------------------------- build SQL

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--production", required=True)
    ap.add_argument("--weekly", required=True)
    ap.add_argument("--daily", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    old_to_new, prod_rows = read_production(a.production)
    weekly_wb = openpyxl.load_workbook(a.weekly, data_only=True)
    weeks = read_weekly(weekly_wb)
    snap, groups = read_stock(weekly_wb)
    days_off = read_days_off(a.daily)

    # Products: one per code, named as in the latest sheet, ordered as they appear.
    name_to_code = {}
    for sheet, old, new, name, qty, total in prod_rows:
        if new or old:
            name_to_code[name.lower()] = new or old_to_new.get(old) or old

    def code_of(old, new, name):
        return new or old_to_new.get(old) or old or name_to_code.get(name.lower()) or name

    products, order = {}, []
    for sheet, old, new, name, qty, total in prod_rows:
        code = code_of(old, new, name)
        if code not in products:
            order.append(code)
        products[code] = dict(code=code, old=old or products.get(code, {}).get("old"), name=name)
    pid = {code: i + 1 for i, code in enumerate(order)}

    production = defaultdict(float)
    checks = []
    for sheet, old, new, name, qty, total in prod_rows:
        code = code_of(old, new, name)
        for d, v in qty.items():
            production[(d, pid[code])] += v
        if total is not None and abs(sum(qty.values()) - total) > 0.01:
            checks.append(f"  {sheet}: {name}: days add up to {sum(qty.values())}, sheet total says {total}")

    sql = ["PRAGMA defer_foreign_keys = ON;"]
    for t in ("roastery_production", "roastery_days", "roastery_stock_levels", "roastery_orders", "roastery_stock_items",
              "roastery_stock_groups", "roastery_weeks", "roastery_products"):
        sql.append(f"DELETE FROM {t};")
    for i, code in enumerate(order):
        p = products[code]
        unit, kg = unit_for(p["name"])
        sql.append(
            "INSERT INTO roastery_products (id, code, old_code, name, unit, kg_per_unit, sort_order) VALUES "
            f"({pid[code]}, {q(code)}, {q(p['old'])}, {q(p['name'])}, {q(unit)}, {q(kg)}, {i + 1});")
    for (d, p), v in sorted(production.items()):
        sql.append(f"INSERT INTO roastery_production (date, product_id, quantity) VALUES ({q(d.isoformat())}, {p}, {q(v)});")
    for d in days_off:
        sql.append(f"INSERT INTO roastery_days (date, day_off, note) VALUES ({q(d.isoformat())}, 1, '');")
    for start, tons, planned, rejected in weeks:
        sql.append("INSERT INTO roastery_weeks (week_start, weekly_tons, planned_tons, rejected_batches) VALUES "
                   f"({q(start.isoformat())}, {q(tons)}, {q(planned)}, {rejected});")

    gid, iid = 0, 0
    for kind in ("green", "roasted"):
        for sort, (gname, g) in enumerate(groups.items()):
            items = g[kind]
            if not items:
                continue
            gid += 1
            unit = "kg" if kind == "green" or gname in GREEN_KG_GROUPS else "pcs"
            sql.append("INSERT INTO roastery_stock_groups (id, kind, name, unit, monthly_target, sort_order) VALUES "
                       f"({gid}, {q(kind)}, {q(gname)}, {q(unit)}, {q(g[kind + '_target'])}, {sort + 1});")
            if kind == "green":
                g["green_id"] = gid
            for s, it in enumerate(items):
                iid += 1
                sql.append("INSERT INTO roastery_stock_items (id, group_id, name, note, sort_order) VALUES "
                           f"({iid}, {gid}, {q(it['name'])}, {q(it.get('note', ''))}, {s + 1});")
                if it["qty"] is not None:
                    sql.append(f"INSERT INTO roastery_stock_levels (item_id, date, quantity) VALUES ({iid}, {q(snap.isoformat())}, {q(it['qty'])});")
    for gname, g in groups.items():
        for o in g["orders"]:
            sql.append("INSERT INTO roastery_orders (group_id, description, supplier, containers, eta, status, note) VALUES "
                       f"({g.get('green_id', 'NULL')}, {q(o['description'])}, {q(o['supplier'])}, {q(o['containers'])}, "
                       f"{q(o['eta'].isoformat() if o['eta'] else None)}, {q(o['status'])}, {q(o['note'])});")

    with open(a.out, "w") as f:
        f.write("\n".join(sql) + "\n")

    # ---- report
    print(f"products: {len(order)}")
    for code in order:
        print(f"  {pid[code]:2} {code:12} {products[code]['old'] or '':12} {unit_for(products[code]['name'])[0]:3} {products[code]['name']}")
    dates = sorted(d for d, _ in production)
    print(f"production entries: {len(production)} from {dates[0]} to {dates[-1]}")
    by_month = defaultdict(float)
    for (d, p), v in production.items():
        kg = unit_for(products[order[p - 1]]["name"])[1]
        by_month[d.strftime("%Y-%m")] += v * (kg or 0) / 1000
    print("tons per month:", {k: round(v, 1) for k, v in sorted(by_month.items())})
    print(f"weeks: {len(weeks)} from {weeks[0][0]} to {weeks[-1][0]}")
    print(f"stock snapshot {snap}: {sum(len(g['green']) for g in groups.values())} green lots, "
          f"{sum(len(g['roasted']) for g in groups.values())} roasted items, "
          f"{sum(len(g['orders']) for g in groups.values())} orders")
    print("days off:", [d.isoformat() for d in days_off])
    print("sheet totals that do not match their days:" if checks else "every sheet total matches its days")
    print("\n".join(checks))


if __name__ == "__main__":
    main()
