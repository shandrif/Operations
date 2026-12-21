"""Turns PRODUCTION_UPDATES.xlsx into migration SQL: each month's sheet is stored exactly as it is, cell by cell
(typed values, dates, formulas, fills, fonts, borders, merged cells, column widths and row heights), so the app
shows and works out the same sheet.

Usage: python3 -I scripts/import_roast_sheets.py PRODUCTION_UPDATES.xlsx migrations/0021_roast_sheets.sql [cached.json]
The optional cached.json gets Excel's saved result of every formula, to check the app's working against it.
"""
import colorsys
import datetime as dt
import json
import re
import sys
from collections import Counter

import openpyxl

src, out = sys.argv[1], sys.argv[2]
cached_out = sys.argv[3] if len(sys.argv) > 3 else None
wb = openpyxl.load_workbook(src)
wb_vals = openpyxl.load_workbook(src, data_only=True)

# Theme colours in Excel's index order: lt1, dk1, lt2, dk2, accent1..6.
theme_xml = wb.loaded_theme.decode() if wb.loaded_theme else ''
scheme = dict(re.findall(r'<a:(dk1|lt1|dk2|lt2|accent\d)>.*?(?:val|lastClr)="([0-9A-Fa-f]{6})"', theme_xml, re.S))
THEME = [scheme.get(k, '000000') for k in ('lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6')]


def tinted(hex6, tint):
    if not tint:
        return hex6.upper()
    r, g, b = (int(hex6[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    l = l * (1 + tint) if tint < 0 else l * (1 - tint) + tint
    return ''.join(f'{round(x * 255):02X}' for x in colorsys.hls_to_rgb(h, l, s))


def colour(c):
    if c is None:
        return None
    if c.type == 'rgb' and isinstance(c.rgb, str):
        return c.rgb[-6:].upper()
    if c.type == 'theme' and c.theme is not None and c.theme < len(THEME):
        return tinted(THEME[c.theme], c.tint or 0)
    if c.type == 'indexed' and c.indexed == 64:
        return None
    return None


def style_of(cell):
    s = {}
    if cell.fill is not None and cell.fill.fill_type == 'solid':
        bg = colour(cell.fill.fgColor)
        if bg:
            s['bg'] = bg
    f = cell.font
    fg = colour(f.color) if f is not None else None
    if fg and fg != '000000':
        s['fg'] = fg
    if f is not None and f.b:
        s['b'] = 1
    if f is not None and f.sz and float(f.sz) != 11:
        s['sz'] = float(f.sz)
    a = cell.alignment
    if a.horizontal in ('left', 'center', 'right'):
        s['h'] = a.horizontal
    if a.vertical in ('top', 'center', 'bottom'):
        s['va'] = a.vertical
    if a.wrap_text:
        s['wrap'] = 1
    for key, side in (('bl', 'left'), ('br', 'right'), ('bt', 'top'), ('bb', 'bottom')):
        st = getattr(cell.border, side).style
        if st:
            s[key] = st
    if cell.number_format and cell.number_format != 'General':
        s['fmt'] = cell.number_format
    return s


def month_of(ws):
    months = Counter(f'{c.value.year}-{c.value.month:02d}' for row in ws.iter_rows(min_col=2, max_col=2) for c in row if isinstance(c.value, dt.datetime))
    return months.most_common(1)[0][0]


def num(v):
    return int(v) if isinstance(v, float) and v.is_integer() else v


sheets, cached, issues = [], {}, []
for ws in wb.worksheets:
    month = month_of(ws)
    styles, index, cells = [], {}, {}
    for row in ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=ws.max_column):
        for c in row:
            st = style_of(c)
            if c.value is None and not st:
                continue
            cell = {}
            v = c.value
            if isinstance(v, dt.datetime):
                cell['d'] = v.strftime('%Y-%m-%d')
            elif isinstance(v, str) and v.startswith('='):
                cell['f'] = v[1:]
            elif isinstance(v, (int, float)):
                cell['v'] = num(v)
            elif v is not None:
                cell['v'] = v
            if st:
                key = json.dumps(st, sort_keys=True)
                if key not in index:
                    index[key] = len(styles)
                    styles.append(st)
                cell['s'] = index[key]
            cells[c.coordinate] = cell
            if 'f' in cell:
                cv = wb_vals[ws.title][c.coordinate].value
                cached.setdefault(month, {})[c.coordinate] = cv
    cols = {}
    for key, d in ws.column_dimensions.items():
        if d.width:
            for i in range(d.min or openpyxl.utils.column_index_from_string(key), (d.max or openpyxl.utils.column_index_from_string(key)) + 1):
                if i <= ws.max_column:
                    cols[openpyxl.utils.get_column_letter(i)] = round(d.width, 2)
    rows = {str(k): d.height for k, d in ws.row_dimensions.items() if d.height}
    data = {
        'cells': cells, 'styles': styles, 'merges': [str(m) for m in ws.merged_cells.ranges],
        'cols': cols, 'rows': rows, 'maxRow': ws.max_row, 'maxCol': ws.max_column,
    }
    if any(s['month'] == month for s in sheets):
        issues.append(f'two sheets for {month}')
    sheets.append({'month': month, 'tab': ws.title, 'data': data})

q = lambda s: "'" + s.replace("'", "''") + "'"
sql = [
    '-- Roasting batches become the PRODUCTION UPDATES workbook itself: one sheet a month, cell by cell, with the',
    '-- sheet\'s own formulas, worked out in the app the way Excel does. Generated by scripts/import_roast_sheets.py.',
    'DROP TABLE IF EXISTS roastery_roast_lines;',
    'DROP TABLE IF EXISTS roastery_roast_days;',
    'DROP TABLE IF EXISTS roastery_blends;',
    'CREATE TABLE roastery_roast_sheets (',
    "  month      TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),",
    '  tab        TEXT NOT NULL,',
    '  data       TEXT NOT NULL CHECK (json_valid(data)),',
    '  updated_by INTEGER REFERENCES users(id),',
    '  updated_at TEXT NOT NULL',
    ');',
]
biggest = 0
for s in sheets:
    stmt = f"INSERT INTO roastery_roast_sheets (month, tab, data, updated_at) VALUES ({q(s['month'])}, {q(s['tab'])}, {q(json.dumps(s['data'], separators=(',', ':')))}, 'import');"
    biggest = max(biggest, len(stmt.encode()))
    sql.append(stmt)
detail = {'file': src.rsplit('/', 1)[-1], 'sheets': [[s['month'], s['tab'], len(s['data']['cells'])] for s in sheets]}
sql.append(f"INSERT INTO audit_log (user_id, department_id, action, entity, details) VALUES (NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'import', 'roasting sheets', {q(json.dumps(detail))});")
open(out, 'w').write('\n'.join(sql) + '\n')
if cached_out:
    json.dump({'sheets': sheets, 'cached': cached}, open(cached_out, 'w'), default=str)
print(f'{len(sheets)} sheets, {sheets[0]["month"]} to {sheets[-1]["month"]}; biggest statement {biggest:,} bytes')
for i in issues:
    print('issue:', i)
