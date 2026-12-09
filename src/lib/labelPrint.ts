// Opening a bought shipping label to print: on its own, or with the order's packing slip after it.
import { labelPdf } from "./packingSlip";
import { labelPicture } from "./shippingApi";
import type { Business, Product, SalesOrder, ShippingLabel } from "../types";

/**
 * Opens the label as a PDF in a new tab, ready to print. The tab is opened straight away (browsers block
 * tabs opened after waiting), then filled in; if it can't open, the PDF is downloaded instead.
 */
export async function printLabel(label: ShippingLabel, business: Business, slip?: { order: SalesOrder; products: Product[] }) {
  const tab = window.open("", "_blank");
  try {
    const picture = await labelPicture(label.url);
    const blob = await labelPdf(picture, business.labelPaper ?? "4x6", slip && { ...slip, business });
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = `label-${label.tracking}.pdf`;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
