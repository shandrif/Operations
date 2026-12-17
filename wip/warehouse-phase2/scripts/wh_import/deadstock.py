#!/usr/bin/env python3
"""Dead Stock sheet -> wh_deadstock_months, wh_deadstock_buckets and wh_deadstock_actions (one month).

build(wb_f, wb_v) returns (sql, checks). The month comes from the title in B1 ('... (December 2026)'); that month's
rows are deleted first, so running it again gives the same result. Only inputs are imported: recoverable value,
percentages, line values, subtotals and the check cell J65 are calculated by the app.
'Items Pending Disposal Approval' (O35) holds a broken '#VALUE!' and is imported as blank. Imported recovery lines
are 'pending': the sheet has no status.

Usage: python3 -I scripts/wh_import/deadstock.py workbook.xlsx
"""
import re
import sys

SHEET = "Dead Stock"
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
# KPI block, column O.
KPI = {
    "total_value": "O27",
    "value_at_risk": "O28",
    "write_off": "O29",
    "stock_lines": "O31",
    "pallets": "O32",
    "pallets_freed": "O33",
    "pending_disposal": "O35",
    "written_off_done": "O36",
}
BUCKET_ROWS = range(27, 32)  # J27:M31
LIST_ROWS = range(40, 64)  # group headers and lines, B40:K63
GROUPS = {
    "return to supplier / sell": "return_sell",
    "transfer to iraq & consumption": "transfer",
    "head office / roastery use": "internal",
    "expected consumption (from disposal items)": "expected",
}
BASES = {"full stock": "full", "expected consumption": "expected"}


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return str(int(v))
    if isinstance(v, (int, float)):
        return repr(float(v)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def number(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def month_of(ws):
    m = re.search(r"(" + "|".join(MONTHS) + r")\s+(20\d\d)", clean(ws["B1"].value).lower())
    if not m:
        raise ValueError("Dead Stock!B1 has no month in its title")
    return f"{m.group(2)}-{MONTHS.index(m.group(1)) + 1:02d}"


def build(wb_f, wb_v):
    ws = wb_v[SHEET]
    month = month_of(ws)
    sql = [f"DELETE FROM {t} WHERE month = '{month}'" for t in ("wh_deadstock_actions", "wh_deadstock_buckets", "wh_deadstock_months")]

    kpi = {k: number(ws[a].value) for k, a in KPI.items()}
    for k in ("stock_lines", "pending_disposal"):
        if kpi[k] is not None:
            kpi[k] = int(round(kpi[k]))
    cols = list(kpi)
    sql.append(f"INSERT INTO wh_deadstock_months (month, {', '.join(cols)}) VALUES ({q(month)}, {', '.join(q(kpi[k]) for k in cols)})")

    bucket_sum = 0.0
    for i, r in enumerate(BUCKET_ROWS, 1):
        label = clean(ws.cell(r, 10).value)
        if not label:
            continue
        value, lo, hi = (number(ws.cell(r, c).value) for c in (11, 12, 13))
        bucket_sum += value or 0
        sql.append(
            "INSERT INTO wh_deadstock_buckets (month, label, from_days, to_days, value, sort_order) "
            f"VALUES ({q(month)}, {q(label)}, {q(None if lo is None else int(lo))}, {q(None if hi is None else int(hi))}, {q(value)}, {i})"
        )

    group, order, lines, qty_sum, value_sum = None, 0, 0, 0.0, 0.0
    groups = {g: [0.0, 0.0] for g in GROUPS.values()}
    for r in LIST_ROWS:
        name = clean(ws.cell(r, 2).value)
        if not name:
            continue
        if name.lower() in GROUPS:
            group = GROUPS[name.lower()]
            continue
        if group is None:
            raise ValueError(f"Dead Stock!B{r} comes before any group header")
        qty, price = number(ws.cell(r, 8).value) or 0, number(ws.cell(r, 9).value) or 0
        basis = BASES[clean(ws.cell(r, 11).value).lower() or "full stock"]
        order += 1
        lines += 1
        qty_sum += qty
        value_sum += qty * price
        groups[group][0] += qty
        groups[group][1] += qty * price
        sql.append(
            "INSERT INTO wh_deadstock_actions (month, grp, item, action, qty, unit_price, basis, status, sort_order) "
            f"VALUES ({q(month)}, {q(group)}, {q(name)}, {q(clean(ws.cell(r, 5).value))}, {q(qty)}, {q(price)}, {q(basis)}, 'pending', {order})"
        )

    checks = {
        "month": month,
        "lines": lines,
        "buckets": len([s for s in sql if s.startswith("INSERT INTO wh_deadstock_buckets")]),
        "total_value": kpi["total_value"],
        "recoverable": round(kpi["total_value"] - kpi["write_off"], 6),
        "excel_recoverable_O30": round(ws["O30"].value, 6),
        "list_qty": round(qty_sum, 6),
        "excel_list_qty_H64": ws["H64"].value,
        "list_value": round(value_sum, 6),
        "excel_list_value_J64": round(ws["J64"].value, 6),
        "group_values": {g: round(v[1], 6) for g, v in groups.items()},
        "excel_group_values": {g: round(ws[f"J{r}"].value, 6) for g, r in zip(GROUPS.values(), (40, 48, 52, 58))},
        "check": round(value_sum - (kpi["total_value"] - kpi["write_off"])),
        "excel_check_J65": ws["J65"].value,
        "bucket_sum": bucket_sum,
        "space_freed_pct": round(kpi["pallets_freed"] / kpi["pallets"], 12),
        "excel_space_freed_O34": round(ws["O34"].value, 12),
        "pending_disposal_raw": ws["O35"].value,
    }
    return sql, checks


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    sql, checks = build(openpyxl.load_workbook(path), openpyxl.load_workbook(path, data_only=True))
    print(len(sql), "SQL statements")
    for k, v in checks.items():
        print(f"{k}: {v}")
