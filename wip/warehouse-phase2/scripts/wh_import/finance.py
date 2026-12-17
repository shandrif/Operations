#!/usr/bin/env python3
"""Stock & logistics history from the Warehouse workbook, as SQL for wh_finance_months and wh_logistics_lines.

Sources:
  'Logistics vs. Sales'  2026 sales and logistics cost (A3:C13), old and approved budget (G3:H14),
                         shipping cost (I19:I30), 2025 invoice / sales / branches (N3:R14), 2026 branches (R15:R26),
                         RM purchases (C35:C40)
  '2025'                 closing stock value Jan 2025 - Nov 2026 (E2:E24, unrounded) and the 2025 notes (H2:H13,
                         translated to English)
  'Stock &logistic Value   '  only used for checks (its stock values are copies, one rounded)
  'Sheet9'               the January 2026 logistics invoice lines (A2:E29)

Rerunnable: it upserts the months it imports and replaces the invoice lines of the months it imports.

Usage: python3 -I scripts/wh_import/finance.py Warehouse.xlsx
"""
import datetime as dt
import re
import sys

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

# The '2025' sheet's notes are in Arabic; the app is English only.
NOTES = {
    "استقرار مخزون": "Stock stable",
    "شهر رمضان": "Ramadan",
    "استلامات شحنات ذيادة": "Increased shipment receipts",
    "استمرار النمو": "Continued growth",
    "استلامات موسمية وشحنات ذيادة": "Seasonal receipts and extra shipments",
    "استلامات قهوة وكاسات": "Coffee and cups receipts",
    "استلامات قهوة وشوكلت": "Coffee and chocolate receipts",
}

FIELDS = ["sales", "logistics_cost", "ship_cost", "budget_old", "budget_new", "closing_stock", "branches", "purchases", "note"]


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def number(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def ym(d):
    return f"{d.year}-{d.month:02d}"


def build(wb_f, wb_v):
    lv = wb_v["Logistics vs. Sales"]
    st = wb_v["2025"]
    s9 = wb_v["Sheet9"]
    months = {}

    def put(month, field, value):
        if value is None:
            return
        months.setdefault(month, {})[field] = value

    # 2026 blocks, one row per month: the month name must match the row.
    for i, name in enumerate(MONTHS):
        m = f"2026-{i + 1:02d}"
        r = 3 + i
        assert clean(lv.cell(r, 1).value) == name and clean(lv.cell(r, 6).value) == name, f"unexpected month row {r}"
        assert clean(lv.cell(19 + i, 6).value) == name, f"unexpected ship cost row {19 + i}"
        put(m, "sales", number(lv.cell(r, 2).value))
        put(m, "logistics_cost", number(lv.cell(r, 3).value))
        put(m, "budget_old", number(lv.cell(r, 7).value))
        put(m, "budget_new", number(lv.cell(r, 8).value))
        put(m, "ship_cost", number(lv.cell(19 + i, 9).value))
        # Actual (I) is a typed copy of C: check rather than import.
        actual = number(lv.cell(r, 9).value)
        assert actual is None or actual == number(lv.cell(r, 3).value), f"I{r} differs from C{r}"

    # Branch service block N:R, Jan 2025 - Dec 2026 (rows 3-26). 2025 sales and invoices only come from here.
    for r in range(3, 27):
        d = lv.cell(r, 14).value
        assert isinstance(d, dt.datetime), f"N{r} is not a date"
        m = ym(d)
        put(m, "branches", None if lv.cell(r, 18).value is None else int(lv.cell(r, 18).value))
        if m < "2026-01":
            put(m, "logistics_cost", number(lv.cell(r, 15).value))
            put(m, "sales", number(lv.cell(r, 16).value))
        else:  # 2026 rows are copies of A:C
            for c, f in ((15, "logistics_cost"), (16, "sales")):
                v = number(lv.cell(r, c).value)
                assert v is None or v == months.get(m, {}).get(f), f"{f} in row {r} differs from block A"

    # RM turns: only purchases are inputs (beginning and closing stock come from the closing stock values).
    for i in range(6):
        r = 35 + i
        assert clean(lv.cell(r, 1).value) == MONTHS[i]
        put(f"2026-{i + 1:02d}", "purchases", number(lv.cell(r, 3).value))

    # Closing stock value and notes, Jan 2025 - Nov 2026 ('2025' sheet D2:H24).
    for r in range(2, 25):
        d = st.cell(r, 4).value
        assert isinstance(d, dt.datetime), f"'2025'!D{r} is not a date"
        m = ym(d)
        put(m, "closing_stock", number(st.cell(r, 5).value))
        note = clean(st.cell(r, 8).value)
        if note:
            if note not in NOTES:
                raise SystemExit(f"No English translation for the note in '2025'!H{r}")
            put(m, "note", NOTES[note])

    # The January 2026 logistics invoice (Sheet9). Totals in row 30 are checked, not imported.
    lines = []
    for r in range(2, 30):
        desc = clean(s9.cell(r, 2).value)
        if not desc:
            continue
        branches, trips, price, ex = (s9.cell(r, c).value for c in (3, 4, 5, 6))
        assert abs(trips * price - ex) < 0.005, f"Sheet9 row {r}: trips x price != cost excl. VAT"
        lines.append(("2026-01", int(s9.cell(r, 1).value), desc, None if branches is None else int(branches), trips, price))

    sql = []
    for m in sorted(months):
        v = months[m]
        cols = [f for f in FIELDS if f in v]
        sql.append(
            f"INSERT INTO wh_finance_months (month, {', '.join(cols)}) VALUES ({q(m)}, {', '.join(q(v[f]) for f in cols)}) "
            f"ON CONFLICT(month) DO UPDATE SET {', '.join(f'{f} = excluded.{f}' for f in cols)}, updated_at = datetime('now');"
        )
    for m in sorted({l[0] for l in lines}):
        sql.append(f"DELETE FROM wh_logistics_lines WHERE month = {q(m)};")
    for l in lines:
        sql.append(
            "INSERT INTO wh_logistics_lines (month, line_no, description, branches, trips, unit_price) VALUES "
            f"({', '.join(q(x) for x in l)});"
        )

    # Totals to compare with the workbook's own cells (keys name the cell).
    def vals(field, lo, hi):
        return [months[m][field] for m in sorted(months) if lo <= m <= hi and field in months[m]]

    def avg(xs):
        return sum(xs) / len(xs)

    ex_vat = sum(round(l[4] * l[5], 2) for l in lines)
    vat = sum(round(round(l[4] * l[5], 2) * 0.15, 2) for l in lines)
    checks = {
        "months imported": len(months),
        "invoice lines imported": len(lines),
        "'Logistics vs. Sales'!I15 actual 2026 total": sum(vals("logistics_cost", "2026-01", "2026-12")),
        "'Logistics vs. Sales'!G15 old budget 2026 total": sum(vals("budget_old", "2026-01", "2026-12")),
        "'Logistics vs. Sales'!H15 approved budget 2026 total": sum(vals("budget_new", "2026-01", "2026-12")),
        "'Logistics vs. Sales'!B15 sales 2026 average": avg(vals("sales", "2026-01", "2026-12")),
        "'Logistics vs. Sales'!I31 shipping cost 2026 average": avg(vals("ship_cost", "2026-01", "2026-12")),
        "'Logistics vs. Sales'!O27 invoice 2025-2026 average": avg(vals("logistics_cost", "2025-01", "2026-12")),
        "'Logistics vs. Sales'!P27 sales 2025-2026 average": avg(vals("sales", "2025-01", "2026-12")),
        "'Logistics vs. Sales'!C41 purchases total": sum(vals("purchases", "2026-01", "2026-12")),
        "'2025'!E25 closing stock average": avg(vals("closing_stock", "2025-01", "2026-12")),
        "'2025'!I25 sales 2025 average": avg(vals("sales", "2025-01", "2025-12")),
        "'Stock &logistic Value   '!E14 closing stock 2026 average": avg(vals("closing_stock", "2026-01", "2026-12")),
        "Sheet9!F30 invoice excl. VAT": ex_vat,
        "Sheet9!G30 VAT": vat,
        "Sheet9!H30 invoice incl. VAT": ex_vat + vat,
    }
    return sql, checks


# The workbook's cached cells each check is compared with.
EXCEL = {
    "'Logistics vs. Sales'!I15 actual 2026 total": ("Logistics vs. Sales", "I15"),
    "'Logistics vs. Sales'!G15 old budget 2026 total": ("Logistics vs. Sales", "G15"),
    "'Logistics vs. Sales'!H15 approved budget 2026 total": ("Logistics vs. Sales", "H15"),
    "'Logistics vs. Sales'!B15 sales 2026 average": ("Logistics vs. Sales", "B15"),
    "'Logistics vs. Sales'!I31 shipping cost 2026 average": ("Logistics vs. Sales", "I31"),
    "'Logistics vs. Sales'!O27 invoice 2025-2026 average": ("Logistics vs. Sales", "O27"),
    "'Logistics vs. Sales'!P27 sales 2025-2026 average": ("Logistics vs. Sales", "P27"),
    "'Logistics vs. Sales'!C41 purchases total": ("Logistics vs. Sales", "C41"),
    "'2025'!E25 closing stock average": ("2025", "E25"),
    "'2025'!I25 sales 2025 average": ("2025", "I25"),
    "'Stock &logistic Value   '!E14 closing stock 2026 average": ("Stock &logistic Value   ", "E14"),
    "Sheet9!F30 invoice excl. VAT": ("Sheet9", "F30"),
    "Sheet9!G30 VAT": ("Sheet9", "G30"),
    "Sheet9!H30 invoice incl. VAT": ("Sheet9", "H30"),
}

if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    wb_f = openpyxl.load_workbook(path, data_only=False)
    wb_v = openpyxl.load_workbook(path, data_only=True)
    sql, checks = build(wb_f, wb_v)
    print(f"{len(sql)} SQL statements")
    for k, v in checks.items():
        ref = EXCEL.get(k)
        excel = wb_v[ref[0]][ref[1]].value if ref else None
        print(f"  {k}: {v:,.2f}" + (f"   (workbook {excel:,.2f})" if excel is not None else ""))
