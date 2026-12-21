# Reads the roastery's PRODUCTION_UPDATES workbook (one sheet a month: batches of each blend per day) and writes the
# migration that loads it into the Batches tab. Each day keeps the kg a batch its own row's formulas used, so the
# app's totals match the sheet. Prints every row where that is not possible and what was used instead.
#   python3 -I scripts/import_roast_batches.py PRODUCTION_UPDATES.xlsx migrations/0020_roast_by_blend.sql
import openpyxl, re, sys, json, datetime, collections, os
p, out = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(p); wv = openpyxl.load_workbook(p, data_only=True)
term = re.compile(r'([A-Z]+)(\d+)(?:\s*\*\s*([0-9.]+))?')
NAMES = {
 'ESPRESSO P25': ('Espresso P25', 'espresso'), 'ESPRESSO P60': ('Espresso P60', 'espresso'), 'ESPRESSO AA': ('Espresso AA', 'espresso'),
 'ESPRESSO GUJI': ('Espresso Guji', 'espresso'), 'DRIP P25': ('Drip P25', 'drip'), 'DRIP P60': ('Drip P60', 'drip'),
 'ETHI': ('Ethiopia B2C', 'other'), 'ETHI B2C': ('Ethiopia B2C', 'other'), 'COLOMBIA': ('Colombia B2C', 'other'), 'COLOMBIA B2C': ('Colombia B2C', 'other'),
 'BRAZIL B2C': ('Brazil B2C', 'other'), 'Drip Ethiopia': ('Drip Ethiopia', 'other'), 'Tiramisso': ('Tiramisso', 'other'),
 'Gedeb B2C': ('Gedeb B2C', 'other'), 'Ethiopia Blend': ('Ethiopia Blend', 'other'), 'Uganda': ('Uganda', 'other'),
 'Costarica B2C': ('Costa Rica B2C', 'other'), 'Passion Fruit B2C': ('Passion Fruit B2C', 'other'), 'Banko Gotiti': ('Banko Gotiti', 'other'),
 'Uganda mananasi BC2': ('Uganda Mananasi B2C', 'other'), 'Golden fruit B2C': ('Golden Fruit B2C', 'other'),
}
def co(f):
    if not isinstance(f, str) or not f.startswith('='): return None
    return {m[1]: (float(m[3]) if m[3] else 1.0) for m in term.finditer(f[1:])}
days = []; issues = []; order = []
GROUPS_OF = {v[0]: v[1] for v in NAMES.values()}
# Each blend's usual green kg a batch across the whole workbook, for a sheet whose green formula never has it.
GLOBAL_G = collections.defaultdict(collections.Counter)
GLOBAL_R = collections.defaultdict(collections.Counter)
for ws in wb.worksheets:
    hdr = {openpyxl.utils.get_column_letter(c): re.sub(r'\s+', ' ', str(ws.cell(3, c).value)).strip() for c in range(2, ws.max_column + 1) if ws.cell(3, c).value}
    gcol = next((k for k, h in hdr.items() if h.upper() == 'GREEN'), None)
    rc = next(k for k, h in hdr.items() if 'ROASTED' in h.upper())
    for r in range(4, ws.max_row + 1):
        crr = co(ws[f'{rc}{r}'].value) if isinstance(ws[f'B{r}'].value, datetime.datetime) else None
        for k, x in (crr or {}).items():
            if k in hdr and hdr[k] in NAMES: GLOBAL_R[NAMES[hdr[k]][0]][x] += 1
    if not gcol: continue
    for r in range(4, ws.max_row + 1):
        cg = co(ws[f'{gcol}{r}'].value) if isinstance(ws[f'B{r}'].value, datetime.datetime) else None
        for k, x in (cg or {}).items():
            if k in hdr and hdr[k] in NAMES: GLOBAL_G[NAMES[hdr[k]][0]][x] += 1
EARLY_GREEN = {'Espresso P25': 20, 'Espresso P60': 60, 'Drip P25': 18.9, 'Drip P60': 57}  # first months had no green column: April 2024's figures
for ws in wb.worksheets:
    v = wv[ws.title]
    hdr = {}
    for c in range(2, ws.max_column + 1):
        h = ws.cell(3, c).value
        if h: hdr[openpyxl.utils.get_column_letter(c)] = re.sub(r'\s+', ' ', str(h)).strip()
    rcol = next(k for k, h in hdr.items() if 'ROASTED' in h.upper())
    gcol = next((k for k, h in hdr.items() if h.upper() == 'GREEN'), None)
    rej = next(k for k, h in hdr.items() if 'REJECT' in h.upper())
    note = next((k for k, h in hdr.items() if 'NOTE' in h.upper()), None)
    blends = [k for k in hdr if k not in ('B', rcol, gcol, rej, note)]
    for b in blends:
        if NAMES[hdr[b]][0] not in order: order.append(NAMES[hdr[b]][0])
    # Each blend's usual factor in this sheet, for rows whose formula leaves it out or is a typed number.
    usualR = collections.defaultdict(collections.Counter); usualG = collections.defaultdict(collections.Counter)
    rows = [r for r in range(4, ws.max_row + 1) if isinstance(ws[f'B{r}'].value, datetime.datetime)]
    for r in rows:
        cr = co(ws[f'{rcol}{r}'].value) or {}; cg = co(ws[f'{gcol}{r}'].value) if gcol else {}
        for b in blends:
            if b in cr: usualR[b][cr[b]] += 1
            if cg and b in cg: usualG[b][cg[b]] += 1
    for r in rows:
        d = ws[f'B{r}'].value.date().isoformat()
        cr = co(ws[f'{rcol}{r}'].value); cg = co(ws[f'{gcol}{r}'].value) if gcol else None
        lines = []
        for b in blends:
            n = ws[f'{b}{r}'].value
            if n in (None, 0, ''): continue
            if not isinstance(n, (int, float)) or n < 0:
                issues.append(f'{ws.title} {d} {hdr[b]}: batches "{n}" not a number'); continue
            name = NAMES[hdr[b]][0]
            rk = cr.get(b) if cr else None
            if rk is None:
                rk = usualR[b].most_common(1)[0][0] if usualR[b] else GLOBAL_R[name].most_common(1)[0][0]
                issues.append(f'{ws.title} {d} {name}: not in the roasted formula{" (typed total)" if cr is None else ""}; used {rk}')
            gk = cg.get(b) if cg else None
            if gk is None:
                if usualG[b]: gk = usualG[b].most_common(1)[0][0]
                elif not gcol: gk = EARLY_GREEN[name]
                else: gk = GLOBAL_G[name].most_common(1)[0][0]
                if cg: issues.append(f'{ws.title} {d} {name}: not in the green formula; used {gk}')
            lines.append({'blend': name, 'batches': n, 'green': gk, 'roasted': rk})
        rv = ws[f'{rej}{r}'].value
        rj = float(rv) if isinstance(rv, (int, float)) and rv else None
        nt = str(ws[f'{note}{r}'].value).strip() if note and ws[f'{note}{r}'].value not in (None, '') else ''
        if not lines and not rj and not nt: continue
        sheetR = v[f'{rcol}{r}'].value; sheetG = v[f'{gcol}{r}'].value if gcol else None
        appR = sum(l['batches'] * l['roasted'] for l in lines); appG = sum(l['batches'] * l['green'] for l in lines) + (rj or 0)
        if isinstance(sheetR, (int, float)) and abs(sheetR - appR) > 0.01: issues.append(f'{ws.title} {d}: roasted app {appR:g} vs sheet {sheetR:g}')
        if isinstance(sheetG, (int, float)) and abs(sheetG - appG) > 0.01: issues.append(f'{ws.title} {d}: green app {appG:g} vs sheet {sheetG:g}')
        days.append({'date': d, 'sheet': ws.title, 'rejection': rj, 'note': nt, 'lines': lines})

# Blends as they stand in the latest sheet, in its column order, with the kg a batch its daily formulas use most.
last = wb.worksheets[-1]
lhdr = {openpyxl.utils.get_column_letter(c): re.sub(r'\s+', ' ', str(last.cell(3, c).value)).strip() for c in range(2, last.max_column + 1) if last.cell(3, c).value}
current = [NAMES[h][0] for h in lhdr.values() if h in NAMES]
std = {}
for name in order:
    g = collections.Counter(); r = collections.Counter()
    for d in days:
        if d['sheet'] != (last.title if name in current else None) and name in current: continue
        for l in d['lines']:
            if l['blend'] == name: g[l['green']] += 1; r[l['roasted']] += 1
    if not g:  # a blend no longer in the latest sheet: its last kg a batch
        ls = [l for d in days for l in d['lines'] if l['blend'] == name]
        g[ls[-1]['green']] += 1; r[ls[-1]['roasted']] += 1
    std[name] = (g.most_common(1)[0][0], r.most_common(1)[0][0])
blend_order = current + [n for n in order if n not in current]

q = lambda v: 'NULL' if v is None else ("'" + str(v).replace("'", "''") + "'" if isinstance(v, str) else repr(float(v)) if not float(v).is_integer() else str(int(v)))
src = os.path.basename(p)
sql = [f"""-- Roasting batches by blend, like the roastery's PRODUCTION UPDATES sheet: each day, the number of batches of each
-- blend, the rejection in kg and a note. Kg comes from each blend's kg a batch, kept on every line as it was saved.
-- Replaces batch-by-batch entry, which was never used (no batches saved). History from {src} is loaded below,
-- {len(days)} days from {days[0]['date']} to {days[-1]['date']}, each with its own row's kg a batch.
-- Generated by scripts/import_roast_batches.py.
DROP TABLE roastery_batches;
DROP TABLE roastery_machine_days;
DROP TABLE roastery_labour_days;

CREATE TABLE roastery_blends (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  grp        TEXT NOT NULL DEFAULT 'other' CHECK (grp IN ('espresso', 'drip', 'other')),
  green_kg   REAL NOT NULL CHECK (green_kg > 0),    -- green kg into one batch
  roasted_kg REAL NOT NULL CHECK (roasted_kg > 0),  -- roasted kg out of one batch
  machine_id INTEGER REFERENCES roastery_machines(id), -- the roaster, for kg per machine hour and labour hour
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE roastery_roast_days (
  date         TEXT PRIMARY KEY,
  rejection_kg REAL CHECK (rejection_kg IS NULL OR rejection_kg >= 0),
  note         TEXT NOT NULL DEFAULT '',
  updated_by   INTEGER REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE roastery_roast_lines (
  date              TEXT NOT NULL REFERENCES roastery_roast_days(date),
  blend_id          INTEGER NOT NULL REFERENCES roastery_blends(id),
  batches           REAL NOT NULL CHECK (batches > 0),
  green_per_batch   REAL NOT NULL CHECK (green_per_batch > 0),
  roasted_per_batch REAL NOT NULL CHECK (roasted_per_batch > 0),
  minutes           REAL, -- minutes a batch on the blend's roaster when saved; empty if it had none
  staff             REAL,
  PRIMARY KEY (date, blend_id)
);
CREATE INDEX roastery_roast_lines_blend ON roastery_roast_lines (blend_id, date);
"""]
sql.append('INSERT INTO roastery_blends (name, grp, green_kg, roasted_kg, active, sort_order) VALUES\n' + ',\n'.join(
    f"  ({q(n)}, {q(GROUPS_OF[n])}, {q(std[n][0])}, {q(std[n][1])}, {1 if n in current else 0}, {i + 1})" for i, n in enumerate(blend_order)) + ';\n')
for i in range(0, len(days), 300):
    chunk = days[i:i + 300]
    sql.append('INSERT INTO roastery_roast_days (date, rejection_kg, note) VALUES\n' + ',\n'.join(f"  ({q(d['date'])}, {q(d['rejection'])}, {q(d['note'])})" for d in chunk) + ';\n')
flat = [(d['date'], l) for d in days for l in d['lines']]
for i in range(0, len(flat), 300):
    chunk = flat[i:i + 300]
    sql.append('INSERT INTO roastery_roast_lines (date, blend_id, batches, green_per_batch, roasted_per_batch)\nSELECT v.column1, b.id, v.column3, v.column4, v.column5 FROM (VALUES\n'
        + ',\n'.join(f"  ({q(dt)}, {q(l['blend'])}, {q(l['batches'])}, {q(l['green'])}, {q(l['roasted'])})" for dt, l in chunk)
        + '\n) v JOIN roastery_blends b ON b.name = v.column2;\n')
months = collections.OrderedDict()
for d in days:
    m = months.setdefault(d['date'][:7], {'days': 0, 'batches': 0, 'roasted_kg': 0, 'green_kg': 0, 'rejection_kg': 0})
    m['days'] += 1; m['rejection_kg'] += d['rejection'] or 0
    for l in d['lines']:
        m['batches'] += l['batches']; m['roasted_kg'] += l['batches'] * l['roasted']; m['green_kg'] += l['batches'] * l['green']
details = {'source': src, 'days': len(days), 'lines': len(flat), 'from': days[0]['date'], 'to': days[-1]['date'],
           'months': {k: {kk: round(vv, 2) for kk, vv in v.items()} for k, v in months.items()}, 'differences_from_sheet': issues}
sql.append(f"""INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
VALUES (NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'import', 'roasting batches', NULL, {q(json.dumps(details))});
""")
open(out, 'w').write('\n'.join(sql))
print('days', len(days), 'lines', len(flat), 'range', days[0]['date'], days[-1]['date'])
print('blends', [(n, GROUPS_OF[n], std[n], n in current) for n in blend_order])
print('issues', len(issues)); print('\n'.join(issues))
for k in list(months)[-3:]: print(k, months[k])
