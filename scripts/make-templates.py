"""Builds the free downloads for the Stavoz blog: python3 scripts/make-templates.py public/templates (needs openpyxl and reportlab)."""
import sys
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

NAVY = "0F1E3D"
ACCENT = "C93D31"
CREAM = "F6F4F1"
LINE = "EAE4DE"
MUTED = "5F5B66"

EXAMPLE = {
    "po": "1042",
    "date": "2026-12-07",
    "needed": "2026-12-18",
    "terms": "Net 30",
    "from": ["Lantern & Co. Candles", "120 Example Street", "Toronto, ON  M5V 0A1", "Sam Lee · orders@lantern.example"],
    "to": ["Northfield Craft Supply", "45 Sample Road", "Mississauga, ON  L5B 0A1", "sales@northfield.example"],
    "ship": ["Lantern & Co. Candles (back door)", "120 Example Street", "Toronto, ON  M5V 0A1"],
    "items": [
        ("SW-20", "Soy wax flakes, 20 kg box", 3, "box", 89.00),
        ("WK-6", "Cotton wicks 6 in, bag of 100", 2, "bag", 12.50),
        ("JR-8A", "Amber jar 8 oz with lid, case of 24", 4, "case", 38.40),
        ("FO-LAV", "Lavender fragrance oil, 1 kg", 2, "bottle", 46.00),
    ],
    "tax_rate": 0.13,
    "shipping": 25.00,
    "notes": "Call before delivery. Part deliveries OK; please quote PO 1042 on the invoice and packing slip.",
}

thin = Side(style="thin", color=LINE)
box = Border(left=thin, right=thin, top=thin, bottom=thin)
head_fill = PatternFill("solid", fgColor=NAVY)
cream_fill = PatternFill("solid", fgColor=CREAM)


def po_sheet(ws, ex=None):
    ws.sheet_view.showGridLines = False
    widths = {"A": 14, "B": 40, "C": 9, "D": 10, "E": 13, "F": 14}
    for col, w in widths.items():
        ws.column_dimensions[col].width = w
    ws["A1"] = "PURCHASE ORDER"
    ws["A1"].font = Font(size=20, bold=True, color=NAVY)
    ws.merge_cells("A1:C1")
    labels = [("PO number", "po"), ("Date", "date"), ("Needed by", "needed"), ("Payment terms", "terms")]
    for i, (label, key) in enumerate(labels):
        r = 1 + i
        ws.cell(r, 5, label).font = Font(bold=True, color=MUTED)
        c = ws.cell(r, 6, ex[key] if ex else "")
        c.border = box
        c.alignment = Alignment(horizontal="right")
    if not ex:
        ws["F1"] = 1001

    def block(top, col, title, lines):
        ws.cell(top, col, title).font = Font(bold=True, color="FFFFFF")
        ws.cell(top, col).fill = head_fill
        for k in range(4):
            c = ws.cell(top + 1 + k, col, lines[k] if lines and k < len(lines) else "")
            c.border = box
        return top + 5

    block(6, 1, "From (your business)", ex["from"] if ex else None)
    ws.merge_cells("A6:B6")
    for r in range(7, 11):
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2)
    block(6, 4, "Supplier", ex["to"] if ex else None)
    ws.merge_cells("D6:F6")
    for r in range(7, 11):
        ws.merge_cells(start_row=r, start_column=4, end_row=r, end_column=6)
    block(12, 1, "Deliver to", ex["ship"] if ex else None)
    ws.merge_cells("A12:B12")
    for r in range(13, 17):
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2)
    ws["D12"] = "Notes for the supplier"
    ws["D12"].font = Font(bold=True, color="FFFFFF")
    ws["D12"].fill = head_fill
    ws.merge_cells("D12:F12")
    ws["D13"] = ex["notes"] if ex else ""
    ws["D13"].alignment = Alignment(wrap_text=True, vertical="top")
    ws.merge_cells("D13:F16")
    for r in range(13, 17):
        for c in range(4, 7):
            ws.cell(r, c).border = box

    hdr = ["Item code", "Description", "Qty", "Unit", "Unit price", "Line total"]
    top = 18
    for i, h in enumerate(hdr):
        c = ws.cell(top, 1 + i, h)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = head_fill
        c.alignment = Alignment(horizontal="center")
    rows = 12
    items = ex["items"] if ex else []
    for k in range(rows):
        r = top + 1 + k
        if k < len(items):
            code, desc, qty, unit, price = items[k]
            vals = [code, desc, qty, unit, price]
            for i, v in enumerate(vals):
                ws.cell(r, 1 + i, v)
        ws.cell(r, 6, f'=IF(OR(C{r}="",E{r}=""),"",C{r}*E{r})')
        for c in range(1, 7):
            cell = ws.cell(r, c)
            cell.border = box
            if k % 2:
                cell.fill = cream_fill
        ws.cell(r, 5).number_format = '#,##0.00'
        ws.cell(r, 6).number_format = '#,##0.00'
    first, last = top + 1, top + rows
    t = last + 1
    ws.cell(t, 5, "Subtotal").font = Font(bold=True)
    ws.cell(t, 6, f"=SUM(F{first}:F{last})")
    ws.cell(t + 1, 4, ex["tax_rate"] if ex else 0)
    ws.cell(t + 1, 4).number_format = "0%"
    ws.cell(t + 1, 4).border = box
    ws.cell(t + 1, 5, "Tax rate / tax").font = Font(bold=True)
    ws.cell(t + 1, 6, f"=ROUND(F{t}*D{t + 1},2)")
    ws.cell(t + 2, 5, "Shipping").font = Font(bold=True)
    ws.cell(t + 2, 6, ex["shipping"] if ex else 0)
    ws.cell(t + 3, 5, "TOTAL").font = Font(bold=True, color=ACCENT, size=12)
    ws.cell(t + 3, 6, f"=F{t}+F{t + 1}+F{t + 2}")
    ws.cell(t + 3, 6).font = Font(bold=True, size=12)
    for r in range(t, t + 4):
        ws.cell(r, 6).number_format = '#,##0.00'
        ws.cell(r, 6).border = box
    ws.cell(t + 5, 1, "Authorised by: ____________________     Date: ____________").font = Font(color=MUTED)
    ws.cell(t + 6, 1, "Please quote the PO number on your invoice and packing slip.").font = Font(italic=True, color=MUTED)
    ws.cell(t + 8, 1, "Free template from Stavoz · stavoz.app/blog/how-to-write-a-purchase-order/").font = Font(size=9, color=MUTED)
    ws.print_area = f"A1:F{t + 8}"
    ws.page_setup.fitToWidth = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    return t + 3


def build_po_xlsx():
    wb = Workbook()
    ws = wb.active
    ws.title = "Purchase order"
    po_sheet(ws)
    ex = wb.create_sheet("Filled-in example")
    po_sheet(ex, EXAMPLE)
    log = wb.create_sheet("PO log")
    log.sheet_view.showGridLines = False
    cols = ["PO number", "Date sent", "Supplier", "Total", "Expected", "Status", "Received on", "Invoice matched?"]
    for i, h in enumerate(cols):
        c = log.cell(1, 1 + i, h)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = head_fill
        log.column_dimensions[chr(65 + i)].width = 16
    log.column_dimensions["C"].width = 28
    dv = DataValidation(type="list", formula1='"Draft,Sent,Part received,Received,Cancelled"', allow_blank=True)
    log.add_data_validation(dv)
    dv.add("F2:F200")
    dv2 = DataValidation(type="list", formula1='"Yes,No - query sent"', allow_blank=True)
    log.add_data_validation(dv2)
    dv2.add("H2:H200")
    log.append(["1042", "2026-12-07", "Northfield Craft Supply", 632.49, "2026-12-18", "Sent", "", ""])
    log["D2"].number_format = '#,##0.00'
    wb.save(OUT / "purchase-order-template.xlsx")


def money(v):
    return f"{v:,.2f}"


def draw_po_pdf(path, ex=None):
    W, H = letter
    c = canvas.Canvas(str(path), pagesize=letter)
    c.setTitle("Purchase order example" if ex else "Purchase order template")
    c.setAuthor("Stavoz")
    m = 48
    navy, accent, muted, line = HexColor("#" + NAVY), HexColor("#" + ACCENT), HexColor("#" + MUTED), HexColor("#D9D2CA")
    if ex:
        c.saveState()
        c.setFillColor(HexColor("#F3E3E1"))
        c.setFont("Helvetica-Bold", 96)
        c.translate(W / 2, H / 2)
        c.rotate(35)
        c.drawCentredString(0, 0, "EXAMPLE")
        c.restoreState()
    c.setFillColor(navy)
    c.setFont("Helvetica-Bold", 24)
    c.drawString(m, H - m - 10, "PURCHASE ORDER")
    c.setFillColor(accent)
    c.rect(m, H - m - 22, 60, 3, fill=1, stroke=0)
    # Right-hand meta
    meta = [("PO number", ex["po"] if ex else ""), ("Date", ex["date"] if ex else ""),
            ("Needed by", ex["needed"] if ex else ""), ("Payment terms", ex["terms"] if ex else "")]
    y = H - m - 2
    for label, val in meta:
        c.setFillColor(muted)
        c.setFont("Helvetica-Bold", 9)
        c.drawRightString(W - m - 120, y - 8, label)
        c.setStrokeColor(line)
        c.rect(W - m - 112, y - 13, 112, 16, fill=0, stroke=1)
        c.setFillColor(navy)
        c.setFont("Helvetica", 10)
        c.drawRightString(W - m - 6, y - 9, val)
        y -= 20

    def block(x, y, w, title, lines, n=4):
        c.setFillColor(navy)
        c.rect(x, y - 16, w, 16, fill=1, stroke=0)
        c.setFillColor(HexColor("#FFFFFF"))
        c.setFont("Helvetica-Bold", 9)
        c.drawString(x + 6, y - 11.5, title.upper())
        c.setStrokeColor(line)
        c.rect(x, y - 16 - n * 15 - 6, w, n * 15 + 6, fill=0, stroke=1)
        c.setFillColor(navy)
        c.setFont("Helvetica", 10)
        for k, t in enumerate(lines or []):
            c.drawString(x + 6, y - 30 - k * 15, t)
        return y - 16 - n * 15 - 6

    top = H - m - 100
    half = (W - 2 * m - 16) / 2
    block(m, top, half, "From (your business)", ex["from"] if ex else None)
    bottom = block(m + half + 16, top, half, "Supplier", ex["to"] if ex else None)
    top2 = bottom - 14
    block(m, top2, half, "Deliver to", ex["ship"] if ex else None, n=3)
    # notes box, wrapped
    x = m + half + 16
    c.setFillColor(navy)
    c.rect(x, top2 - 16, half, 16, fill=1, stroke=0)
    c.setFillColor(HexColor("#FFFFFF"))
    c.setFont("Helvetica-Bold", 9)
    c.drawString(x + 6, top2 - 11.5, "NOTES FOR THE SUPPLIER")
    c.setStrokeColor(line)
    c.rect(x, top2 - 16 - 51, half, 51, fill=0, stroke=1)
    if ex:
        from reportlab.lib.utils import simpleSplit
        c.setFillColor(navy)
        c.setFont("Helvetica", 9.5)
        for k, t in enumerate(simpleSplit(ex["notes"], "Helvetica", 9.5, half - 12)[:3]):
            c.drawString(x + 6, top2 - 30 - k * 13, t)

    # Items table
    ty = top2 - 16 - 51 - 22
    cols = [("Item code", 70), ("Description", 0), ("Qty", 40), ("Unit", 50), ("Unit price", 70), ("Line total", 76)]
    fixed = sum(w for _, w in cols)
    desc_w = W - 2 * m - fixed
    xs, x0 = [], m
    for name, w in cols:
        w = w or desc_w
        xs.append((name, x0, w))
        x0 += w
    c.setFillColor(navy)
    c.rect(m, ty - 18, W - 2 * m, 18, fill=1, stroke=0)
    c.setFillColor(HexColor("#FFFFFF"))
    c.setFont("Helvetica-Bold", 9)
    for name, x, w in xs:
        if name in ("Qty", "Unit price", "Line total"):
            c.drawRightString(x + w - 6, ty - 12.5, name.upper())
        else:
            c.drawString(x + 6, ty - 12.5, name.upper())
    rows = 10
    rh = 20
    items = ex["items"] if ex else []
    sub = 0.0
    for k in range(rows):
        ry = ty - 18 - (k + 1) * rh
        if k % 2:
            c.setFillColor(HexColor("#" + CREAM))
            c.rect(m, ry, W - 2 * m, rh, fill=1, stroke=0)
        c.setStrokeColor(line)
        c.line(m, ry, W - m, ry)
        if k < len(items):
            code, desc, qty, unit, price = items[k]
            total = qty * price
            sub += total
            c.setFillColor(navy)
            c.setFont("Helvetica", 9.5)
            vals = [code, desc, str(qty), unit, money(price), money(total)]
            for (name, x, w), v in zip(xs, vals):
                if name in ("Qty", "Unit price", "Line total"):
                    c.drawRightString(x + w - 6, ry + 6.5, v)
                else:
                    c.drawString(x + 6, ry + 6.5, v)
    c.setStrokeColor(line)
    tb = ty - 18 - rows * rh
    c.rect(m, tb, W - 2 * m, rows * rh + 18, fill=0, stroke=1)
    for name, x, w in xs[1:]:
        c.line(x, tb, x, ty - 18)

    # Totals
    tax = round(sub * ex["tax_rate"], 2) if ex else None
    ship = ex["shipping"] if ex else None
    tot = round(sub + tax + ship, 2) if ex else None
    lines = [("Subtotal", sub if ex else None), (f"Tax ({int(ex['tax_rate'] * 100)}%)" if ex else "Tax", tax),
             ("Shipping", ship), ("TOTAL", tot)]
    y = tb - 6
    lx = xs[-2][1]
    for label, val in lines:
        big = label == "TOTAL"
        c.setFillColor(accent if big else navy)
        c.setFont("Helvetica-Bold", 11 if big else 9.5)
        c.drawRightString(lx + xs[-2][2] - 6, y - 13, label)
        c.setStrokeColor(line)
        c.rect(xs[-1][1], y - 18, xs[-1][2], 18, fill=0, stroke=1)
        c.setFillColor(navy)
        if val is not None:
            c.drawRightString(W - m - 6, y - 13, money(val))
        y -= 18

    # Sign-off
    c.setFillColor(muted)
    c.setFont("Helvetica", 9.5)
    c.drawString(m, y - 4, "Authorised by: ______________________________")
    c.drawString(m, y - 22, "Date: ________________")
    c.setFont("Helvetica-Oblique", 9)
    c.drawString(m, m + 14, "Please quote the PO number on your invoice and packing slip.")
    c.setFont("Helvetica", 8)
    c.drawRightString(W - m, m, "Free template from Stavoz · stavoz.app/blog/how-to-write-a-purchase-order/")
    c.showPage()
    c.save()
    return sub, tax, ship, tot


def build_count_sheets():
    # Printable PDF count sheet
    W, H = letter
    c = canvas.Canvas(str(OUT / "stock-count-sheet.pdf"), pagesize=letter)
    c.setTitle("Stock count sheet")
    c.setAuthor("Stavoz")
    m = 40
    navy, accent, muted, line = HexColor("#" + NAVY), HexColor("#" + ACCENT), HexColor("#" + MUTED), HexColor("#D9D2CA")
    c.setFillColor(navy)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(m, H - m - 8, "STOCK COUNT SHEET")
    c.setFillColor(accent)
    c.rect(m, H - m - 18, 60, 3, fill=1, stroke=0)
    c.setFillColor(muted)
    c.setFont("Helvetica", 10)
    fields = [("Area / shelf", 170), ("Counted by", 120), ("Date", 80), ("Start", 50), ("Finish", 50)]
    x = m
    y = H - m - 46
    for label, w in fields:
        c.drawString(x, y, label)
        c.setStrokeColor(line)
        c.line(x, y - 16, x + w - 8, y - 16)
        x += w
    cols = [("SKU / barcode", 92), ("Product", 0), ("Unit", 44), ("System qty", 68), ("Counted", 60), ("Difference", 64), ("Reason / note", 114)]
    fixed = sum(w for _, w in cols)
    desc = W - 2 * m - fixed
    xs, x0 = [], m
    for name, w in cols:
        w = w or desc
        xs.append((name, x0, w))
        x0 += w
    ty = H - m - 88
    c.setFillColor(navy)
    c.rect(m, ty - 18, W - 2 * m, 18, fill=1, stroke=0)
    c.setFillColor(HexColor("#FFFFFF"))
    c.setFont("Helvetica-Bold", 8.5)
    for name, x, w in xs:
        c.drawString(x + 5, ty - 12.5, name.upper())
    rows, rh = 26, 21
    for k in range(rows):
        ry = ty - 18 - (k + 1) * rh
        if k % 2:
            c.setFillColor(HexColor("#" + CREAM))
            c.rect(m, ry, W - 2 * m, rh, fill=1, stroke=0)
        c.setStrokeColor(line)
        c.line(m, ry, W - m, ry)
    tb = ty - 18 - rows * rh
    c.rect(m, tb, W - 2 * m, rows * rh + 18, fill=0, stroke=1)
    for name, x, w in xs[1:]:
        c.line(x, tb, x, ty - 18)
    c.setFillColor(muted)
    c.setFont("Helvetica", 8.5)
    c.drawString(m, tb - 16, "Difference = Counted − System qty. Count what is physically there, one product at a time. Common reasons: damaged, sample,")
    c.drawString(m, tb - 28, "delivery short, sold as the wrong item, not yet received.   Checked by: ____________________")
    c.setFont("Helvetica", 8)
    c.drawRightString(W - m, m - 14, "Free template from Stavoz · stavoz.app/blog/how-to-do-a-stock-count/")
    c.showPage()
    c.save()

    # Spreadsheet version with a difference formula
    wb = Workbook()
    ws = wb.active
    ws.title = "Count sheet"
    ws.sheet_view.showGridLines = False
    ws["A1"] = "STOCK COUNT SHEET"
    ws["A1"].font = Font(size=18, bold=True, color=NAVY)
    for i, label in enumerate(["Area / shelf", "Counted by", "Date"]):
        ws.cell(2 + i, 1, label).font = Font(bold=True, color=MUTED)
        ws.cell(2 + i, 2).border = box
    hdr = ["SKU / barcode", "Product", "Unit", "System qty", "Counted", "Difference", "Value of difference", "Unit cost", "Reason / note"]
    widths = [16, 34, 8, 12, 11, 12, 18, 11, 30]
    for i, (h, w) in enumerate(zip(hdr, widths)):
        cell = ws.cell(6, 1 + i, h)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head_fill
        cell.alignment = Alignment(horizontal="center", wrap_text=True)
        ws.column_dimensions[chr(65 + i)].width = w
    for r in range(7, 107):
        ws.cell(r, 6, f'=IF(E{r}="","",E{r}-D{r})')
        ws.cell(r, 7, f'=IF(OR(F{r}="",H{r}=""),"",F{r}*H{r})')
        ws.cell(r, 7).number_format = '#,##0.00;[Red]-#,##0.00'
        ws.cell(r, 8).number_format = '#,##0.00'
        for col in range(1, 10):
            ws.cell(r, col).border = box
    ws["F4"] = "Net value of differences"
    ws["F4"].font = Font(bold=True)
    ws["G4"] = "=SUM(G7:G106)"
    ws["G4"].number_format = '#,##0.00;[Red]-#,##0.00'
    ws["G4"].font = Font(bold=True)
    ws["A108"] = "Free template from Stavoz · stavoz.app/blog/how-to-do-a-stock-count/"
    ws["A108"].font = Font(size=9, color=MUTED)
    ws.freeze_panes = "A7"
    wb.save(OUT / "stock-count-sheet.xlsx")


build_po_xlsx()
draw_po_pdf(OUT / "purchase-order-template.pdf")
print("example totals", draw_po_pdf(OUT / "purchase-order-example.pdf", EXAMPLE))
build_count_sheets()
