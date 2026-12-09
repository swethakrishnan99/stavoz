// The packing slip that goes in the box, plain like Shopify's own: the shop at the top, who it's for and
// how it gets to them, what's in it with a tick box per line, and how to reach the shop at the bottom.
// No prices, since it is often a gift.
import type { Business, Product, SalesOrder } from "../types";

/** Rows for the slip; a bundle lists what goes in it underneath */
export function slipRows(order: SalesOrder, products: Product[]): string[][] {
  return order.lines.flatMap((l) => {
    const p = products.find((x) => x.id === l.productId);
    const row = ["", l.name, p?.id ?? "", `${l.qty}`];
    if (!p?.bundle) return [row];
    const inside = p.bundle.map((b) => {
      const item = products.find((x) => x.id === b.productId);
      return ["", `   in the box: ${item?.name ?? b.productId}`, item?.id ?? "", `${b.qty * l.qty}`];
    });
    return [row, ...inside];
  });
}

/** "December 8, 2026" */
const longDate = (stamp: string) => new Date(`${stamp.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The words on the slip, apart from the items */
export function slipText(order: SalesOrder, business: Business) {
  const pickup = order.shipping?.kind === "pickup" || (!order.shipping && !order.address);
  const to = {
    title: pickup ? "Pickup by" : "Ship to",
    lines: [order.customer || "Customer", ...(!pickup && order.address ? order.address.split(/,\s*|\n/) : []), ...(order.phone ? [order.phone] : [])],
  };
  const how = [
    ...(order.shipping ? [order.shipping.name, ...(order.shipping.place ? [order.shipping.place] : [])] : []),
    ...(order.payment?.method ? [`Payment: ${order.payment.method}${order.payment.paid ? " (paid)" : ""}`] : []),
  ];
  const contact = [business.email, business.phone, business.website].map((x) => x?.trim()).filter(Boolean).join(" · ");
  return {
    shop: business.name,
    order: `Order ${order.number}`,
    date: longDate(order.at),
    to,
    how,
    footer: [business.name, ...(business.address ? [business.address.split(/\n+/).map((x) => x.trim()).filter(Boolean).join(", ")] : []), ...(contact ? [contact] : [])],
  };
}

type Pdf = InstanceType<(typeof import("jspdf"))["jsPDF"]>;
type AutoTable = (typeof import("jspdf-autotable"))["default"];

/** Saves an order's packing slip as a PDF */
export async function downloadPackingSlip(order: SalesOrder, business: Business, products: Product[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  drawSlip(pdf, autoTable, order, business, products);
  pdf.save(`packing-slip-${order.number.replace(/[^\w-]+/g, "")}.pdf`);
}

/** Saves the packing slips of several orders as one PDF, one order per page, to print in one go */
export async function downloadPackingSlips(orders: SalesOrder[], business: Business, products: Product[]) {
  if (orders.length === 1) return downloadPackingSlip(orders[0], business, products);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  orders.forEach((o, i) => {
    if (i > 0) pdf.addPage("letter", "portrait");
    drawSlip(pdf, autoTable, o, business, products);
  });
  pdf.save(`packing-slips-${orders.length}-orders.pdf`);
}

/** The shipping label (a 4×6 picture), on 4×6 label paper or on letter paper, with the packing slip after it if asked */
export async function labelPdf(picture: string, paper: "4x6" | "letter", slip?: { order: SalesOrder; business: Business; products: Product[] }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = paper === "4x6" ? new jsPDF({ unit: "pt", format: [288, 432] }) : new jsPDF({ unit: "pt", format: "letter" });
  const type = picture.startsWith("data:image/png") ? "PNG" : "JPEG";
  if (paper === "4x6") pdf.addImage(picture, type, 0, 0, 288, 432);
  else pdf.addImage(picture, type, 54, 54, 288, 432);
  if (slip) {
    pdf.addPage("letter", "portrait");
    drawSlip(pdf, autoTable, slip.order, slip.business, slip.products);
  }
  return pdf.output("blob");
}

/** Draws the packing slip on the PDF's current (letter) page */
function drawSlip(pdf: Pdf, autoTable: AutoTable, order: SalesOrder, business: Business, products: Product[]) {
  const text = slipText(order, business);
  const left = 54;
  const right = 558;
  pdf.setTextColor(17);
  pdf.setDrawColor(17);

  // The shop, with its logo, and the order
  let y = 60;
  if (business.logo) {
    try {
      const { width, height } = pdf.getImageProperties(business.logo);
      const scale = Math.min(150 / width, 56 / height);
      pdf.addImage(business.logo, "JPEG", left, y - 10, width * scale, height * scale);
      y += height * scale + 8;
    } catch {
      // an unreadable logo is left out
    }
  }
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(17);
  pdf.text(pdf.splitTextToSize(text.shop.toUpperCase(), 300), left, y + 10);
  pdf.setFontSize(13);
  pdf.text(text.order, right, 62, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);
  pdf.text(text.date, right, 79, { align: "right" });
  y = Math.max(y + 30, 100);
  pdf.setLineWidth(0.8);
  pdf.line(left, y, right, y);

  // Who it's for, and how it gets to them
  const heading = (words: string, x: number, at: number) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.setCharSpace(0.8);
    pdf.text(words.toUpperCase(), x, at);
    pdf.setCharSpace(0);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
  };
  y += 26;
  heading(text.to.title, left, y);
  pdf.text(text.to.lines, left, y + 18);
  if (text.how.length) {
    heading("Delivery method", 320, y);
    pdf.text(text.how, 320, y + 18);
  }
  y += 18 + Math.max(text.to.lines.length, text.how.length) * 13.5 + 14;
  pdf.line(left, y, right, y);

  // What's in the box
  autoTable(pdf, {
    startY: y + 18,
    margin: { left, right: 612 - right },
    head: [["Packed", "Items", "SKU", "Qty"]],
    body: slipRows(order, products),
    theme: "plain",
    styles: { font: "helvetica", fontSize: 11, textColor: 17, cellPadding: { top: 7, bottom: 7, left: 0, right: 6 }, lineColor: 210, lineWidth: { bottom: 0.5 } },
    headStyles: { fontSize: 9.5, fontStyle: "bold", lineColor: 17, lineWidth: { bottom: 0.8 } },
    columnStyles: { 0: { cellWidth: 62 }, 2: { cellWidth: 100 }, 3: { halign: "right", cellWidth: 40, cellPadding: { top: 7, bottom: 7, left: 0, right: 0 } } },
    didParseCell: (data) => {
      if (data.section === "head" && data.column.index === 3) data.cell.styles.halign = "right";
    },
    didDrawCell: (data) => {
      // an empty tick box on each line that is packed on its own
      if (data.section === "body" && data.column.index === 0 && !String((data.row.raw as string[])[1]).startsWith("   ")) {
        pdf.setLineWidth(0.8);
        pdf.setDrawColor(17);
        pdf.rect(data.cell.x + 2, data.cell.y + data.cell.height / 2 - 6, 11, 11);
      }
    },
  });
  y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 30;

  if (order.note) {
    heading("Notes", left, y);
    const note = pdf.splitTextToSize(order.note, right - left);
    pdf.text(note, left, y + 18);
    y += 18 + note.length * 13.5 + 10;
  }

  // Thank you, and how to reach the shop
  y = Math.max(y + 24, 640);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("Thank you for shopping with us!", 306, y, { align: "center" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  text.footer.forEach((line, i) => {
    pdf.setTextColor(i === 0 ? 17 : 85);
    pdf.text(line, 306, y + 17 + i * 14, { align: "center" });
  });
}
