// Keeps a connected Shopify store up to date by itself: a few seconds after stock changes reach the
// cloud (from this device or the team's), the server sends Shopify what's now available.
import { useCallback, useEffect, useRef } from "react";
import { shopifyPush, shopifyStatus } from "../lib/shopifyApi";

const STOCK = ["products", "movements", "sales"]; // what changes the stock a store should show
const WAIT_MS = 3_000; // several quick changes go together
const RECHECK_MS = 10 * 60_000; // how long to trust "connected / not connected"

export default function useShopifyAutoSend(accessToken: () => Promise<string | null>) {
  const known = useRef<{ businessId: string; connected: boolean; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const send = useCallback(
    async (businessId: string) => {
      const token = await accessToken();
      if (!token) return;
      const k = known.current;
      if (!k || k.businessId !== businessId || Date.now() - k.at > RECHECK_MS) {
        const s = await shopifyStatus(businessId, token);
        known.current = { businessId, connected: !!(s.configured && s.connected), at: Date.now() };
      }
      if (known.current?.connected) await shopifyPush(businessId, token);
    },
    [accessToken]
  );

  /** For the cloud sync: call after each round with the kinds of record that moved */
  return useCallback(
    (businessId: string, touched: string[]) => {
      if (!touched.some((c) => STOCK.includes(c))) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(businessId).catch(() => {}), WAIT_MS);
    },
    [send]
  );
}

