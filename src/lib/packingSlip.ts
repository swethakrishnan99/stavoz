// The packing slip that goes in the box: who it's for, what's in it, and a tick box per line.
// No prices, since it is often a gift.
import { clockTime, shortDate } from "./dates";
import type { Business, Product, SalesOrder } from "../types";

/** Rows for the slip; a bundle lists what goes in it underneath */
export function slipRows(order: SalesOrder, products: Product[]): string[][] {
  return order.lines.flatMap((l) => {
    const p = products.find((x) => x.id === l.productId);
    const row = ["", `${l.qty}`, l.name, p?.id ?? ""];
    if (!p?.bundle) return [row];
    const inside = p.bundle.map((b) => {
      const item = products.find((x) => x.id === b.productId);
      return ["", `${b.qty * l.qty}`, `   in the box: ${item?.name ?? b.productId}`, item?.id ?? ""];
    });
    return [row, ...inside];
  });
}

/** Saves an order's packing slip as a PDF */
export async function downloadPackingSlip(order: SalesOrder, business: Business, products: Product[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(20);
  pdf.text("Packing slip", 48, 64);
  pdf.setFontSize(12);
  pdf.text(`Order ${order.number}`, 564, 64, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);
  pdf.text([`From: ${business.name}`, `Ordered: ${shortDate(order.at.slice(0, 10))}, ${clockTime(order.at)} · ${order.channel}`], 48, 92);
  pdf.setFont("helvetica", "bold");
  pdf.text("Ship to", 48, 136);
  pdf.setFont("helvetica", "normal");
  const shipTo = [order.customer || "Customer", ...(order.address ? order.address.split(/,\s*|\n/) : [])];
  pdf.text(shipTo, 48, 154);
  const top = 154 + shipTo.length * 14 + 18;
  autoTable(pdf, {
    startY: top,
    head: [["Packed", "Qty", "Item", "SKU"]],
    body: slipRows(order, products),
    headStyles: { fillColor: [15, 30, 61] },
    columnStyles: { 0: { cellWidth: 56 }, 1: { halign: "right", cellWidth: 48 }, 3: { cellWidth: 90 } },
    didDrawCell: (data) => {
      // an empty tick box on each line that is packed on its own
      if (data.section === "body" && data.column.index === 0 && !String((data.row.raw as string[])[2]).startsWith("   ")) {
        pdf.rect(data.cell.x + 18, data.cell.y + data.cell.height / 2 - 6, 12, 12);
      }
    },
  });
  if (order.note) {
    const y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 28;
    pdf.setFont("helvetica", "bold");
    pdf.text("Note", 48, y);
    pdf.setFont("helvetica", "normal");
    pdf.text(pdf.splitTextToSize(order.note, 500), 48, y + 16);
  }
  pdf.setFontSize(10);
  pdf.setTextColor(110);
  pdf.text(`Thank you for your order! — ${business.name}`, 48, 750);
  pdf.save(`packing-slip-${order.number.replace(/[^\w-]+/g, "")}.pdf`);
}
