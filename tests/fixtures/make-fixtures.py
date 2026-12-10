"""Makes the inventory files the import tests read: an Excel workbook the way a kitchen keeps one
(title, sections per area, formulas, a total row), the same workbook re-saved by LibreOffice, an
old .xls, and a Google Sheets-style CSV export. Run: python3 tests/fixtures/make-fixtures.py"""
import csv, datetime, os, subprocess, tempfile
from openpyxl import Workbook
from openpyxl.styles import Font

here = os.path.dirname(os.path.abspath(__file__))

wb = Workbook()
ws = wb.active
ws.title = "Count"
ws["A1"] = "Zoto Kitchen Inventory - Nov 30, 2026"
ws["A1"].font = Font(bold=True, size=14)
ws["A2"] = "Counted by"
ws["B2"] = "Steven"
ws.append(["Item", "Item #", "Pack", "Unit", "Count", "Unit Cost", "Ext. Value", "Par"])
rows = [
    ("WALK-IN",),
    ("Chicken Breast", "SUPC 4471", "4/10 LB", "CS", 2.5, 129.60, None, 3),
    ("Heavy Cream 40%", "SUPC 1180", "12/1 QT", "CS", 1, 48.00, None, None),
    ("Butter, unsalted", "SUPC 2203", "36/1 LB", "LB", 14, 3.10, None, None),
    ("FREEZER",),
    ("Shrimp 16/20", "SUPC 9001", "5/2 LB", "CS", 1.5, 92.50, None, 2),
    ("REACH-INS",),
    ("Butter unsalted", "SUPC 2203", "36/1 LB", "LB", 4, 3.10, None, None),
    ("DRY STORAGE",),
    ("Jasmine Rice", "SUPC 3310", "25 LB", "LB", 30, 0.98, None, None),
    ("Lemons", "SUPC 5120", "115 CT", "EA", 40, 0.37, None, None),
]
for r in rows:
    ws.append(list(r))
    n = ws.max_row
    if len(r) > 1:
        ws[f"G{n}"] = f"=E{n}*F{n}"
        ws[f"F{n}"].number_format = '"$"#,##0.00'
last = ws.max_row
ws.append(["Total", None, None, None, None, None, f"=SUM(G4:G{last})"])
# A date cell (stored as a number with a date format) and a hidden notes sheet, to be ignored.
ws["D2"] = "Date"
ws["E2"] = datetime.date(2026, 11, 30)
ws["E2"].number_format = "mm/dd/yyyy"
hidden = wb.create_sheet("Notes")
hidden["A1"] = "Item"
hidden["B1"] = "Count"
hidden["A2"] = "Do not import"
hidden["B2"] = 99
hidden.sheet_state = "hidden"
xlsx = os.path.join(here, "inventory-nov.xlsx")
wb.save(xlsx)

# LibreOffice writes shared strings, styles and cached formula results its own way.
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["soffice", "--headless", "--convert-to", "xlsx", "--outdir", tmp, xlsx], check=True, capture_output=True)
    os.replace(os.path.join(tmp, "inventory-nov.xlsx"), os.path.join(here, "inventory-nov-libreoffice.xlsx"))
    subprocess.run(["soffice", "--headless", "--convert-to", "xls", "--outdir", tmp, xlsx], check=True, capture_output=True)
    os.replace(os.path.join(tmp, "inventory-nov.xls"), os.path.join(here, "inventory-old.xls"))

# What Google Sheets gives for File > Download > CSV: one header, a Location column.
with open(os.path.join(here, "inventory-sheets.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["Location", "Product", "Size", "On Hand", "UOM", "Price", "Category"])
    w.writerow(["Walk-in", "Chicken breast", "40 LB", "1 1/2", "case", "$129.60", "Meat"])
    w.writerow(["Walk-in", "Romaine hearts", "", "12", "lb", "$1.05", "Produce"])
    w.writerow(["Dry storage", "Flour, all-purpose", "50#", "2", "bag", "$18.00", "Dry goods"])
    w.writerow(["", "", "", "", "", "", ""])
    w.writerow(["", "TOTAL", "", "", "", "$248.00", ""])
# A monthly workbook the way many groups keep one: a tab per month, a two-row header ("EOM" over
# "TOTAL"), weekly received and usage columns, an ACTUAL count that is sometimes left blank (then
# EOM is used), two category columns (codes, then words), costs per case and per lb, and an
# order-notes tab. Made-up items; the layout follows real restaurant-group sheets.
wb = Workbook()
wb.remove(wb.active)
def month(title, counts):
    ws = wb.create_sheet(title)
    ws.append(["", "", "", "", "", "SRT", "RCVD WEEK OF", "", "USAGE WEEK OF", "", "EOM", "ACTUAL", "CS", "LB", "", "TOTAL"])
    ws.append(["CAT", "CAT", "DESCRIPTION", "SIZE", "VENDOR", "TOTAL", datetime.date(2025, 10, 6), datetime.date(2025, 10, 13),
               datetime.date(2025, 10, 6), datetime.date(2025, 10, 13), "TOTAL", "TOTAL (CT)", "COST", "COST", "COST %", "ON-HAND"])
    items = [("KTB", "PROTEIN", "Chicken breast", "4/10 LB", "SYSCO", 129.60, 3.24),
             ("KTB", "PRODUCE", "Lemons", "115 CT", "FRESHPOINT", 42.00, None),
             ("KTB", "DRY GOODS", "Jasmine rice", "25 LB", "SYSCO", 24.50, 0.98)]
    for (code, cat, name, size, vendor, cs, lb), (start, eom, actual) in zip(items, counts):
        ws.append([code, cat, name, size, vendor, start, 1, None, 1, None, eom, actual, cs, lb, 0.3, None])
        n = ws.max_row
        ws[f"P{n}"] = f"=L{n}*M{n}"
month("KITCHEN INV OCT 25", [(3, 3, 2.5), (2, 1, None), (4, 3, 2)])
month("KITCHEN INV NOV 25", [(2.5, 2, 1.5), (1, 1, 1), (2, 2, 4)])
notes = wb.create_sheet("ORDER NOTES")
notes.append(["SYSCO - 10/10", "Description", "QTY"])
notes.append(["", "Chicken breast", "2CS"])
notes.append(["", "Jasmine rice", "1CS"])
wb.save(os.path.join(here, "kitchen-monthly.xlsx"))
print("made fixtures in", here)
