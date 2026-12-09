// What Pro adds, in the words the plan card and the pricing page use
export const PRO_FEATURES = [
  "More than 500 products",
  "More than 3 people on the team",
  "Shopify, Square and QuickBooks: stock, orders and books stay in step by themselves",
  "Shipping labels from your orders, through your own EasyPost account",
  "When to order: \"order 40 by Friday\", from sales speed and supplier wait",
  "Ask Stavoz: 100 AI questions a day instead of 10",
];

// What Free includes, for the side-by-side on Settings → Plan
export const FREE_FEATURES = [
  "Up to 500 products",
  "Up to 3 people on the team",
  "Orders, deliveries, counts and reports",
  "Importing products from Shopify",
  "Ask Stavoz: 10 AI questions a day",
];

/** Free's product limit, as a sentence when adding `adding` products would go over it (null when it's fine) */
export function productLimitMessage(pro: boolean, limit: number, have: number, adding: number): string | null {
  if (pro || have + adding <= limit) return null;
  const room = Math.max(0, limit - have);
  return `Free covers ${limit} products${room ? `, so there's room for ${room} more` : ", and that's all used"}. Start Pro in Settings → Plan for more.`;
}

/** Free's team limit, as a sentence when adding someone would go over it */
export function teamLimitMessage(pro: boolean, limit: number, have: number): string | null {
  if (pro || have < limit) return null;
  return `Free covers ${limit} people. Start Pro in Settings → Plan to add more.`;
}
