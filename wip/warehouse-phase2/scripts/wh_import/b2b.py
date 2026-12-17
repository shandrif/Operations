#!/usr/bin/env python3
"""B2B sales history from the Warehouse workbook, as SQL for the wh_b2b_* tables.

Sources:
  'B2B'        product block A4:AA50 (qty B:M, net sales P:AA) and customer block A59:AA97, both Jan-Dec.
               Cell comments in the month cells become the month's note (X59 'credit note').
  'B2B Sales'  customer x category x product lines A3:Q95: qty D:K (Jan - Aug, Aug only up to the 17th) and the
               line's total net sales Q for 1 Jan - 17 Aug. Column B gives the product categories.

The year is not written in either sheet. It is 2026: the workbook was created on 8 Feb 2026 and last saved on
13 Dec 2026, December is a part month in 'B2B' (482k SAR vs 3.07M in November), and every other sheet is 2026.

Names: the app is English only. Arabic customer names get an English (transliterated) name; the ERP name is kept as
erp_name. Arabic text is dropped from bilingual product names.

Rerunnable: it adds customers and products it does not have yet (by ERP name) and replaces the year's figures.

Usage: python3 -I scripts/wh_import/b2b.py Warehouse.xlsx
"""
import re
import sys

YEAR = "2026"
LINES_THROUGH = "2026-08-17"  # 'B2B Sales' header K2 'Aug (till 17)'

# English names for the Arabic-only customers (transliterated; to be confirmed by the department).
CUSTOMER_EN = {
    "شركة كيمارت تريدينج ليميتيد": "Keemart Trading Limited",
    "شركة افاق كيوتيك للتجارة العامة": "Afaq Qtech General Trading Co.",
    "خط الحرير للاعمال": "Khat Al Harir for Business (Silk Road)",
    "شركة فنجان الشمال التجارية": "Fenjan Al Shamal Trading Co.",
    "شركة سر الخلطة المتميزة التجارية": "Sir Al Khalta Al Mutamayiza Trading Co.",
    "مؤسسة نقوة الكيف التجارية": "Naqwat Al Kaif Trading Est.",
    "شركة الاتصالات العامة شركة شخص واحد": "General Communications Co. (one-person company)",
    "محامص وزنة الكيف للقهوة": "Waznat Al Kaif Coffee Roasters",
    "محل بتلات البن للتجارة": "Batlat Al Bun Trading Shop",
    "شركة الفكر الفريد لتقنية المعلومات (شركة شخص واحد)": "Al Fikr Al Fareed IT Co. (one-person company)",
    "مؤسسة القمة الاقتصادية الذهبية": "Al Qimma Al Iqtisadiya Al Dhahabiya Est.",
    "شركة الخيال اللامحدود للتجارة": "Al Khayal Al Lamahdood Trading Co.",
}
# Bilingual product names: the English part.
PRODUCT_EN = {
    "Ethiopian Drip Coffee Bags UFO / أكياس قهوة مقطرة اثيوبية": "Ethiopian Drip Coffee Bags UFO",
    "Blend Drip Coffee Bags UFO /أكياس قهوة مقطرة مزيج": "Blend Drip Coffee Bags UFO",
    "Cold Mug – Green (National) Fazaa/ كوب بارد - أخضر(الفزعة)": "Cold Mug – Green (National) Fazaa",
    "Hot Mug – Green (National) Fazaa)/ ( كوب ساخن - أخضر (الفزعة": "Hot Mug – Green (National) Fazaa",
    "Roasted Coffee (Ethiopian) 1 KG Branches قهوة محمصة (إثيوبية)": "Roasted Coffee (Ethiopian) 1 KG Branches",
    "Roasted Coffee (Colombian) 1 KG Branches قهوة محمصة (كولومبية)": "Roasted Coffee (Colombian) 1 KG Branches",
}
ARABIC = re.compile(r"[؀-ۿ]")

# 'B2B' layout: qty Jan..Dec in B..M (2..13), net sales Jan..Dec in P..AA (16..27).
QTY_COL, SALES_COL = 2, 16
PRODUCT_ROWS = range(4, 51)    # A4:A50, Grand Total in row 51
CUSTOMER_ROWS = range(59, 98)  # A59:A97, Grand Total in row 98
LINE_ROWS = range(3, 96)       # 'B2B Sales' A3:A95, Grand Total in row 96


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def number(v, where):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise SystemExit(f"{where} is not a number: {v!r}")
    return v


def whole(v, where):
    n = number(v, where)
    if n is None:
        return None
    if float(n) != int(n):
        raise SystemExit(f"{where} is not a whole quantity: {n!r}")
    return int(n)


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def english(erp, table):
    name = table.get(erp, erp)
    if ARABIC.search(name):
        raise SystemExit(f"No English name for {erp!r}")
    return name


def col(c):
    s = ""
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def block(ws_v, ws_f, rows, label):
    """[(erp_name, [(month, qty, net_sales, note)])] for one block of the 'B2B' sheet."""
    out = []
    for r in rows:
        name = clean(ws_v.cell(r, 1).value)
        assert name and name != "Grand Total", f"B2B!A{r}: expected a {label} name"
        months = []
        for i in range(12):
            qty = whole(ws_v.cell(r, QTY_COL + i).value, f"B2B!{col(QTY_COL + i)}{r}")
            sales = number(ws_v.cell(r, SALES_COL + i).value, f"B2B!{col(SALES_COL + i)}{r}")
            notes = [clean(ws_f.cell(r, c).comment.text) for c in (QTY_COL + i, SALES_COL + i) if ws_f.cell(r, c).comment]
            # Comments are signed 'Author:\ntext'; keep the text.
            note = "; ".join(clean(n.split(":", 1)[1] if ":" in n else n) for n in notes)
            note = note[:1].upper() + note[1:]
            if qty is not None or sales is not None or note:
                months.append((f"{YEAR}-{i + 1:02d}", qty, float(sales) if sales is not None else None, note))
        out.append((name, months))
    names = [n for n, _ in out]
    assert len(names) == len(set(names)), f"duplicate {label} names in B2B"
    return out


def build(wb_f, wb_v):
    b2b, b2b_f, sales = wb_v["B2B"], wb_f["B2B"], wb_v["B2B Sales"]
    assert clean(b2b["A3"].value) == "Product" and clean(b2b["A58"].value) == "Customer"
    assert [clean(b2b.cell(3, QTY_COL + i).value) for i in range(12)][0] == "Jan" and clean(b2b.cell(3, SALES_COL + 11).value) == "Dec"
    assert clean(b2b["A51"].value) == "Grand Total" and clean(b2b["A98"].value) == "Grand Total"
    assert clean(sales["A96"].value) == "Grand Total" and clean(sales["K2"].value).startswith("Aug")

    products = block(b2b, b2b_f, PRODUCT_ROWS, "product")
    customers = block(b2b, b2b_f, CUSTOMER_ROWS, "customer")

    # 'B2B Sales' lines; categories come from here.
    lines, category = [], {}
    for r in LINE_ROWS:
        cust, cat, prod = (clean(sales.cell(r, c).value) for c in (1, 2, 3))
        assert cust and cat and prod, f"'B2B Sales'!A{r}:C{r} incomplete"
        if category.setdefault(prod, cat) != cat:
            raise SystemExit(f"'B2B Sales'!B{r}: {prod!r} has two categories")
        qty = [(f"{YEAR}-{i + 1:02d}", whole(sales.cell(r, 4 + i).value, f"'B2B Sales'!{col(4 + i)}{r}")) for i in range(12)]
        assert all(v is None for _, v in qty[8:]), f"'B2B Sales' row {r} has Sep-Dec figures"
        lines.append((cust, prod, [(m, v) for m, v in qty if v is not None], float(number(sales.cell(r, 17).value, f"'B2B Sales'!Q{r}") or 0)))
    pairs = [(c, p) for c, p, _, _ in lines]
    assert len(pairs) == len(set(pairs)), "a customer x product line appears twice in 'B2B Sales'"

    product_names = [n for n, _ in products]
    unknown = sorted({p for _, p in pairs} - set(product_names))
    assert not unknown, f"'B2B Sales' products not in B2B: {unknown}"
    customer_names = [n for n, _ in customers]
    extra_customers = [c for c in dict.fromkeys(c for c, _ in pairs) if c not in customer_names]  # e.g. Keeta

    sql = []
    for i, erp in enumerate(customer_names + extra_customers):
        sql.append(
            "INSERT INTO wh_b2b_customers (name, erp_name, sort_order) VALUES "
            f"({q(english(erp, CUSTOMER_EN))}, {q(erp)}, {i + 1}) ON CONFLICT(erp_name) DO NOTHING;"
        )
    for i, erp in enumerate(product_names):
        sql.append(
            "INSERT INTO wh_b2b_products (name, erp_name, category, sort_order) VALUES "
            f"({q(english(erp, PRODUCT_EN))}, {q(erp)}, {q(category.get(erp, ''))}, {i + 1}) "
            "ON CONFLICT(erp_name) DO UPDATE SET category = excluded.category WHERE wh_b2b_products.category = '';"
        )

    like = q(f"{YEAR}-%")
    sql.append(f"DELETE FROM wh_b2b_customer_months WHERE month LIKE {like};")
    sql.append(f"DELETE FROM wh_b2b_product_months WHERE month LIKE {like};")
    sql.append(f"DELETE FROM wh_b2b_line_months WHERE line_id IN (SELECT id FROM wh_b2b_lines WHERE year = {q(YEAR)});")
    sql.append(f"DELETE FROM wh_b2b_lines WHERE year = {q(YEAR)};")

    cid = lambda erp: f"(SELECT id FROM wh_b2b_customers WHERE erp_name = {q(erp)})"
    pid = lambda erp: f"(SELECT id FROM wh_b2b_products WHERE erp_name = {q(erp)})"
    for table, key, rows, ref in (
        ("wh_b2b_customer_months", "customer_id", customers, cid),
        ("wh_b2b_product_months", "product_id", products, pid),
    ):
        for erp, months in rows:
            for m, qty, s, note in months:
                sql.append(f"INSERT INTO {table} ({key}, month, qty, net_sales, note) VALUES ({ref(erp)}, {q(m)}, {q(qty)}, {q(s)}, {q(note)});")

    for cust, prod, months, total in lines:
        sql.append(
            "INSERT INTO wh_b2b_lines (year, customer_id, product_id, total_sales, sales_through) VALUES "
            f"({q(YEAR)}, {cid(cust)}, {pid(prod)}, {q(total)}, {q(LINES_THROUGH)});"
        )
        line = f"(SELECT id FROM wh_b2b_lines WHERE year = {q(YEAR)} AND customer_id = {cid(cust)} AND product_id = {pid(prod)})"
        for m, v in months:
            sql.append(f"INSERT INTO wh_b2b_line_months (line_id, month, qty) VALUES ({line}, {q(m)}, {v});")

    def tot(rows, idx):
        return sum((x[idx] or 0) for _, months in rows for x in months)

    checks = {
        "customers imported": len(customer_names) + len(extra_customers),
        "products imported": len(product_names),
        "customer months imported": sum(len(m) for _, m in customers),
        "product months imported": sum(len(m) for _, m in products),
        "lines imported": len(lines),
        "B2B!N51 product qty total": tot(products, 1),
        "B2B!AB51 product net sales total": tot(products, 2),
        "B2B!N98 customer qty total": tot(customers, 1),
        "B2B!AB98 customer net sales total": tot(customers, 2),
        "B2B!AD98 customer net sales with VAT": tot(customers, 2) * 1.15,
        "B2B!AA98 December net sales": sum((x[2] or 0) for _, months in customers for x in months if x[0] == f"{YEAR}-12"),
        "'B2B Sales'!D96:O96 line qty by month, summed": sum(v for _, _, months, _ in lines for _, v in months),
        "'B2B Sales'!Q96 line net sales total": sum(t for *_, t in lines),
    }
    return sql, checks


# The workbook's cached cells each check is compared with (a list is summed).
EXCEL = {
    "B2B!N51 product qty total": ("B2B", ["N51"]),
    "B2B!AB51 product net sales total": ("B2B", ["AB51"]),
    "B2B!N98 customer qty total": ("B2B", ["N98"]),
    "B2B!AB98 customer net sales total": ("B2B", ["AB98"]),
    "B2B!AD98 customer net sales with VAT": ("B2B", ["AD98"]),
    "B2B!AA98 December net sales": ("B2B", ["AA98"]),
    "'B2B Sales'!D96:O96 line qty by month, summed": ("B2B Sales", [f"{c}96" for c in "DEFGHIJKLMNO"]),
    "'B2B Sales'!Q96 line net sales total": ("B2B Sales", ["Q96"]),
}


def excel_value(wb_v, key):
    sheet, cells = EXCEL[key]
    return sum(wb_v[sheet][c].value or 0 for c in cells)


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    wb_f = openpyxl.load_workbook(path, data_only=False)
    wb_v = openpyxl.load_workbook(path, data_only=True)
    sql, checks = build(wb_f, wb_v)
    print(f"{len(sql)} SQL statements")
    for k, v in checks.items():
        excel = excel_value(wb_v, k) if k in EXCEL else None
        print(f"  {k}: {v:,.2f}" + (f"   (workbook {excel:,.2f})" if excel is not None else ""))
