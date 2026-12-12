// The browser tab, and the title bar of the installed app, name the screen you're on ("Products · Stavoz")
// instead of the home page's long search title. The home page, sign-in and setup keep index.html's title.
import type { Screen } from "../types";

export const HOME_TITLE = "Stavoz: simple inventory for small and home businesses";

const NAMES: Record<Screen, string> = {
  dashboard: "Dashboard",
  products: "Products",
  product: "Products",
  movements: "Stock movements",
  locations: "Locations",
  reports: "Reports",
  settings: "Settings",
  scan: "Scan",
  sales: "Orders",
  deliveries: "Deliveries",
  assistant: "Ask Stavoz",
  messages: "Messages",
};

/** "Products · Stavoz", or just "Stavoz"-named screens as they are; `productName` for one product's page */
export function windowTitle(screen: Screen, productName?: string): string {
  if (screen === "assistant") return NAMES.assistant;
  const name = screen === "product" && productName ? productName : NAMES[screen];
  return `${name} · Stavoz`;
}
