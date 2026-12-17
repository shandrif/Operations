#!/usr/bin/env python3
"""KPIs sheet -> wh_kpis (definitions and notes) and wh_kpi_values (Jan..Nov 2026).

build(wb_f, wb_v) returns (sql, checks). Definitions are matched by KPI name and updated in place; that
year's values for those KPIs are deleted first, so running it again gives the same result.
Average, % vs target, status and the summary panel are calculated by the app and not imported
(including the hardcoded RM turns average of 4 in R5).

Usage: python3 -I scripts/wh_import/kpis.py workbook.xlsx
"""
import re
import sys

SHEET = "KPIs"
FIRST_ROW, LAST_ROW = 3, 10
MONTH_COLS = range(7, 18)  # G..Q = Jan..Nov
DIRECTIONS = {"higher is better": "higher", "lower is better": "lower"}


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(float(v)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def year_of(ws):
    m = re.search(r"(20\d\d)", clean(ws["A1"].value))
    if not m:
        raise ValueError("KPIs!A1 has no year in its title")
    return m.group(1)


def month_of(header):
    names = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    return names.index(clean(header).lower()[:3]) + 1


def build(wb_f, wb_v):
    ws = wb_v[SHEET]
    year = year_of(ws)
    sql, names = [], []
    checks = {"kpis": 0, "values": 0, "value_sum": 0.0, "weight_sum": 0.0}
    for r in range(FIRST_ROW, LAST_ROW + 1):
        name = clean(ws.cell(r, 3).value)
        if not name:
            continue
        target = ws.cell(r, 4).value
        weight = ws.cell(r, 6).value
        direction = DIRECTIONS[clean(ws.cell(r, 5).value).lower()]
        values = [(month_of(ws.cell(2, c).value), ws.cell(r, c).value) for c in MONTH_COLS]
        values = [(m, v) for m, v in values if isinstance(v, (int, float))]
        top = max([abs(v) for _, v in values] + [0])
        unit = "pct" if target <= 1 and top <= 1.5 else "number"
        names.append(name)
        checks["kpis"] += 1
        checks["weight_sum"] += weight
        sql.append(
            "INSERT INTO wh_kpis (category, goal, name, unit, target, direction, weight, sort_order, notes, active) "
            f"VALUES ({q(clean(ws.cell(r, 1).value))}, {q(clean(ws.cell(r, 2).value))}, {q(name)}, {q(unit)}, "
            f"{q(target)}, {q(direction)}, {q(weight)}, {r - FIRST_ROW + 1}, {q(clean(ws.cell(r, 21).value))}, 1) "
            "ON CONFLICT (name) DO UPDATE SET category = excluded.category, goal = excluded.goal, unit = excluded.unit, "
            "target = excluded.target, direction = excluded.direction, weight = excluded.weight, "
            "sort_order = excluded.sort_order, notes = excluded.notes, active = 1"
        )
        sql.append(
            f"DELETE FROM wh_kpi_values WHERE month BETWEEN '{year}-01' AND '{year}-12' "
            f"AND kpi_id = (SELECT id FROM wh_kpis WHERE name = {q(name)})"
        )
        for m, v in values:
            sql.append(
                "INSERT INTO wh_kpi_values (kpi_id, month, value) "
                f"SELECT id, '{year}-{m:02d}', {q(v)} FROM wh_kpis WHERE name = {q(name)}"
            )
            checks["values"] += 1
            checks["value_sum"] = round(checks["value_sum"] + v, 9)
    # The sheet's own figures to compare against (cached values of its formulas).
    checks["excel_value_sum"] = sum(
        ws.cell(r, c).value for r in range(FIRST_ROW, LAST_ROW + 1) for c in MONTH_COLS if isinstance(ws.cell(r, c).value, (int, float))
    )
    checks["excel_overall_with_hardcoded_rm"] = ws["X3"].value
    checks["excel_green_yellow_red"] = (ws["X4"].value, ws["X5"].value, ws["X6"].value)
    checks["year"] = year
    return sql, checks


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    sql, checks = build(openpyxl.load_workbook(path), openpyxl.load_workbook(path, data_only=True))
    print(len(sql), "SQL statements")
    for k, v in checks.items():
        print(f"{k}: {v}")
