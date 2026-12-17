#!/usr/bin/env python3
"""No. of Branches + Branch & Area Management + hidden Sheet1 -> wh_branches (one branch master).

build(wb_f, wb_v) returns (sql, checks). 'No. of Branches' is the base list (110 names, region from its block, Western
city from the notes in D74:D77 and from Sheet1). 'Branch & Area Management' adds the area manager and the ROM, whose
name, phone and email are split out of one text cell; '( CLOSED )' in a name sets the status to closed. Sheet1 adds
spellings and the Western city. Names are matched by a normalised spelling plus the ALIASES map below; every other
spelling is kept as an alias. Names found on no earlier list are added as branches of their own (see unmatched()).

Rows are upserted by name (ON CONFLICT(name) DO UPDATE), so running it again gives the same result and keeps ids and
branches added in the app.

Usage: python3 -I scripts/wh_import/branches.py workbook.xlsx
"""
import json
import re
import sys

COUNT_SHEET = "No. of Branches"
AREA_SHEET = "Branch & Area Management"
CITY_SHEET = "Sheet1"
# 'No. of Branches': region blocks (first row, last row) and the total row closing each block.
BLOCKS = [("Riyadh", 4, 58, 59), ("Eastern", 60, 66, 67), ("Western", 68, 95, 96), ("North", 97, 106, 107), ("South", 108, 117, 118)]
GRAND_TOTAL_ROW = 119
REGION = {"Northern": "North", "Southern": "South", "North": "North", "South": "South", "Riyadh": "Riyadh", "Eastern": "Eastern", "Western": "Western"}
WESTERN_CITIES = {"Jeddah", "Makkah", "Taif", "Madina"}
# The D74:D77 notes split the Western block by city (Jeddah 11, Makkah 10, Taif 3, Madina 4). These Western branches
# are not on Sheet1, so their city comes from the note's split.
CITY_EXTRA = {
    "Madina Haram": "Madina",
    "Al Haram Makkah": "Makkah",
    "Jed-Northern Ubhor": "Jeddah",
    "Mec-Nawariyah B": "Makkah",
    "Mec-Jabal Alnour": "Makkah",
    "Mec-Haram 2": "Makkah",
}
# Other spellings that the normalised name does not catch -> name on 'No. of Branches'.
ALIASES = {
    # Branch & Area Management
    "BREAK STATION": "Break Station Buraydah",
    "AZIZIYA KHOBAR": "Aziziyah Khober",
    "AL AHASA": "Al Ahsa",
    "AL AHSA 2": "AlAhsa Mubarraz",
    "ATYAF MALL": "Atyaf Mall Khobar",
    "TAIF CITY": "Al Taif",
    "TAIF AL JAWAHRA": "Taif Aljawhara",
    "MAKKAH MAYAN": "Mayan Makkah",
    "MAKKAH SHOWQIA": "Shawqiyah Makkah",
    "MAKKAH HARAM": "Al Haram Makkah",
    "MADINA J WALK": "J Walk Madina",
    "MADINA SULTANA": "Medina Sultana",
    "J VISION": "Vision",
    "J VIEW": "J View",
    "JEDDAH HAMDANIYA": "Jeddah Hamdaniyah",
    "JEDDAH TAIBA": "Jeddah Taibah",
    "NASEEM JEDDAH": "Al Naseem - Jeddah",
    "JEDDAH QARANIYA": "Jeddah Qarniya",
    "SULEMANIYA": "Sulaimaniya",
    "KING FAHAD METRO STATION": "King Fahad Station",
    "ALINMA METRO STATION": "Al Inma Station",
    "RIYADH THUMAMAH": "Thumama Qurtubah",
    "THUMAMA 2 ALMUNISYA": "Thumama 2",
    "AL FALAH": "Falah Riyadh",
    "TAWUN": "Taawun",
    "PRINCESS NOURA UNIVERSITY": "PNU Store",
    "NARJIS": "Nargis",
    "WADI LABAN 1": "Wadi Laban",
    "AIZIZIYA RIYADH": "Aziziya Riyadh",
    "AL KHARJ CITY": "Al Kharj 2",
    "SAIB BANK": "SAUDI INVESTMENT BANK",
    "ALRAJHI BANK": "AL RAJHI BANK",
    "RIYADH RIMAL": "Riyadh Remal",
    "RAYAN": "Rayyan",
    "SAFA": "Safa 2",
    "QADISIYA": "Al Qadisiya",
    "RAWDAH 2": "Al Rawdah 2",
    "TRANSIT KHURAIS": "Khurais Transit",
    "JANADRIYAH": "Riyadh Al Janadriyah",
    "RIYADH TUWAIQ": "Tuwaiq Riyadh",
    "SHIFA 1": "Al Shifa",
    "QASSER ALHOKM": "Qasr Al Hokm",
    "ALDEERA": "Riyadh Al Deerah",
    "RIYADH ALKHUZAM": "Riyadh Kuzham",
    "SAKAKA": "Skaka Eliane Avenue",
    # Sheet1
    "INMA BANK METRO": "Al Inma Station",
    "FALAH": "Falah Riyadh",
    "KING FAHAD METRO": "King Fahad Station",
    "PRINCESS NOURA": "PNU Store",
    "QASR AL HUKUM": "Qasr Al Hokm",
    "DEERAH": "Riyadh Al Deerah",
    "JANADERIYA": "Riyadh Al Janadriyah",
    "RIYADH CAMPUS": "Riyadh Compass",
    "KHUZAM": "Riyadh Kuzham",
    "RIMAL": "Riyadh Remal",
    "RIMAL 2": "Riyadh Remal 2",
    "THUMAMAH 2": "Thumama 2",
    "HAFER AL BATIN": "Hafar Albatin",
    "WALY AL AHD": "Waly Al Ahd 1 Makkah",
    "WALY AL AHD 2": "Waly Al Ahd 2 Makkah",
    "MAKKAH ZAIDI": "Zaidi Makkah",
    "TAIF JAWHARA": "Taif Aljawhara",
    "TAIF SHIFA": "Taif Alshifa Transit",
    "ABHA TALAGA": "Abha Talga",
    "NAJRAN": "Najran King Saud",
}
# Matches the department should confirm: the spelling alone does not settle them.
GUESSED = ["AL AHSA 2", "RIYADH THUMAMAH", "AL KHARJ CITY", "SAFA", "SHIFA 1", "SAKAKA", "NAJRAN", "TAIF CITY", "MAKKAH HARAM"]


def clean(v):
    return re.sub(r"\s+", " ", str(v).replace("\xa0", " ")).strip() if v is not None else ""


def norm(s):
    s = re.sub(r"\(\s*CLOSED\s*\)", " ", s.upper())
    return re.sub(r"[^A-Z0-9]+", " ", s).strip()


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def split_rom(text):
    """'FAHAD ALOTEBE  +966 559090872,  fahad.alotebe@halfm.sa' -> (name, '+966559090872', email)."""
    t = clean(text)
    email = re.search(r"\S+@\S+", t)
    email = email.group(0).strip(",;").lower() if email else ""
    phone = re.search(r"(\+966\s*)?(5\d{8})\b", t)
    name = re.split(r"[,\d+]|\S+@", t)[0].strip(" ,")
    return name, ("+966" + phone.group(2)) if phone else "", email


def title(name):
    return " ".join(w.capitalize() for w in name.split())


def merge(wb_v):
    """The branch master as a list of dicts, plus the match log."""
    ws = wb_v[COUNT_SHEET]
    branches, by_key = [], {}

    def add(b):
        branches.append(b)
        by_key[norm(b["name"])] = b

    for region, first, last, _ in BLOCKS:
        for r in range(first, last + 1):
            name = clean(ws.cell(r, 1).value)
            if name:
                add({"name": name, "region": region, "city": "", "area_manager": "", "rom_name": "", "rom_phone": "", "rom_email": "",
                     "status": "open", "aliases": [], "note": "", "sources": {COUNT_SHEET}, "sort": len(branches) + 1})

    log = {"matched_by_alias": [], "added": [], "region_differs": []}

    def find(name):
        k = norm(name)
        if k in by_key:
            return by_key[k]
        if k in ALIASES:
            log["matched_by_alias"].append((name, ALIASES[k], k in GUESSED))
            return by_key[norm(ALIASES[k])]
        return None

    def alias(b, name):
        if norm(name) != norm(b["name"]) and all(norm(name) != norm(a) for a in b["aliases"]):
            b["aliases"].append(re.sub(r"\s*\(\s*CLOSED\s*\)\s*", "", name, flags=re.I).strip())

    ws = wb_v[AREA_SHEET]
    for r in range(2, ws.max_row + 1):
        region, name, am, rom = (clean(ws.cell(r, c).value) for c in range(1, 5))
        if not name or region not in REGION:
            continue  # the table's totals row
        region = REGION[region]
        b = find(name)
        if b is None:
            b = {"name": title(norm(name)), "region": region, "city": "", "status": "open", "aliases": [], "sources": set(),
                 "note": "Not on 'No. of Branches'; listed on 'Branch & Area Management'.", "sort": len(branches) + 1}
            add(b)
            log["added"].append((name, AREA_SHEET, region))
        elif b["region"] != region:
            log["region_differs"].append((name, b["region"], region))
        alias(b, name)
        b["sources"].add(AREA_SHEET)
        b["area_manager"] = am
        b["rom_name"], b["rom_phone"], b["rom_email"] = split_rom(rom)
        if re.search(r"\(\s*CLOSED\s*\)", name, re.I):
            b["status"] = "closed"

    ws = wb_v[CITY_SHEET]
    group = "Riyadh"  # A2:A49 is merged but empty; by its names it is Riyadh
    for r in range(2, ws.max_row + 1):
        label, name = clean(ws.cell(r, 1).value), clean(ws.cell(r, 2).value)
        if label:
            group = label
        if not name or name == "Grand Total":
            continue
        region = "Western" if group in WESTERN_CITIES else group
        b = find(name)
        if b is None:
            b = {"name": name, "region": region, "city": "", "area_manager": "", "rom_name": "", "rom_phone": "", "rom_email": "",
                 "status": "open", "aliases": [], "sources": set(), "note": "Only on the hidden 'Sheet1' list.", "sort": len(branches) + 1}
            add(b)
            log["added"].append((name, CITY_SHEET, region))
        elif b["region"] != region:
            log["region_differs"].append((name, b["region"], region))
        alias(b, name)
        b["sources"].add(CITY_SHEET)
        if group in WESTERN_CITIES:
            b["city"] = group
    for name, city in CITY_EXTRA.items():
        b = by_key[norm(name)]
        b["city"] = b["city"] or city
    return branches, log


def unmatched(branches):
    """Branches that are missing from one or more of the three lists, by list."""
    sheets = [COUNT_SHEET, AREA_SHEET, CITY_SHEET]
    return {f"not on {s}": [b["name"] for b in branches if s not in b["sources"]] for s in sheets}


def build(wb_f, wb_v):
    branches, log = merge(wb_v)
    sql = []
    for b in branches:
        cols = {
            "name": b["name"], "region": b["region"], "city": b["city"], "area_manager": b.get("area_manager", ""),
            "rom_name": b.get("rom_name", ""), "rom_phone": b.get("rom_phone", ""), "rom_email": b.get("rom_email", ""),
            "status": b["status"], "aliases": json.dumps(b["aliases"], ensure_ascii=False, separators=(",", ":")), "note": b["note"], "sort_order": b["sort"],
        }
        keys = list(cols)
        sql.append(
            f"INSERT INTO wh_branches ({', '.join(keys)}) VALUES ({', '.join(q(cols[k]) for k in keys)}) "
            f"ON CONFLICT(name) DO UPDATE SET {', '.join(f'{k} = excluded.{k}' for k in keys if k != 'name')}, updated_at = datetime('now')"
        )

    # Checks: what was imported, keyed by the workbook cell that holds the sheet's own total (see CACHED).
    ws_f = wb_f[COUNT_SHEET]
    checks = {}
    for region, _, _, total_row in BLOCKS:
        assert str(ws_f.cell(total_row, 2).value).startswith("=COUNTA"), f"{COUNT_SHEET}!B{total_row} is not a COUNTA"
        checks[f"'{COUNT_SHEET}'!B{total_row} Total {region}"] = sum(1 for b in branches if b["region"] == region and COUNT_SHEET in b["sources"])
    checks[f"'{COUNT_SHEET}'!B{GRAND_TOTAL_ROW} Grand Total"] = sum(1 for b in branches if COUNT_SHEET in b["sources"])
    checks[f"'{AREA_SHEET}'!B94 branch count"] = sum(1 for b in branches if AREA_SHEET in b["sources"])
    checks[f"'{CITY_SHEET}' branches (B2:B98, 97 names)"] = sum(1 for b in branches if CITY_SHEET in b["sources"])
    for city, n in [("Jeddah", 11), ("Makkah", 10), ("Taif", 3), ("Madina", 4)]:
        checks[f"Western {city} (typed note D74:D77 says {n})"] = sum(1 for b in branches if b["city"] == city)
    checks["branches in the master"] = len(branches)
    checks["closed branches ('( CLOSED )' in the name)"] = sum(1 for b in branches if b["status"] == "closed")
    return sql, checks


if __name__ == "__main__":
    import openpyxl

    path = sys.argv[1]
    wf = openpyxl.load_workbook(path, data_only=False)
    wv = openpyxl.load_workbook(path, data_only=True)
    sql, checks = build(wf, wv)
    print(f"{len(sql)} statements")
    for k, v in checks.items():
        cell = re.match(r"'(.+)'!(B\d+) ", k)
        cached = wv[cell.group(1)][cell.group(2)].value if cell else None
        print(f"  {k}: {v}" + ("" if cached is None else f"  (workbook {cached}{'' if cached == v else ', DIFFERS'})"))
    branches, log = merge(wv)
    print("Added (not on No. of Branches):", log["added"])
    print("Region differs:", log["region_differs"])
    print("Matched by alias, to confirm:", [x for x in log["matched_by_alias"] if x[2]])
    for k, v in unmatched(branches).items():
        print(f"{k} ({len(v)}):", v)
