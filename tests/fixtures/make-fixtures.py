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
print("made fixtures in", here)
