// What came back from a service's permission or payment page (/settings?shopify=connected, ?quickbooks=failed, ?billing=success).
// Read once when the page loads, because Settings can appear, disappear and appear again while the
// business loads after a sign-in; reading it from the address each time lost it after the first.
import { useEffect, useState } from "react";

const found: Record<string, string | null> = {};
const params = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
for (const name of ["shopify", "quickbooks", "billing"]) found[name] = params.get(name);

/** The result for this service, shown for as long as the card has been on screen a moment; then it's used up */
export function useConnectResult<T>(name: string, results: Record<string, T>): T | undefined {
  const [result] = useState(() => (found[name] ? results[found[name]!] : undefined));
  useEffect(() => {
    if (!result) return;
    const done = setTimeout(() => (found[name] = null), 3000);
    return () => clearTimeout(done);
  }, [name, result]);
  return result;
}

/** For tests: as if the page had just loaded with this address */
export function setConnectResultFrom(search: string) {
  const p = new URLSearchParams(search);
  for (const name of ["shopify", "quickbooks", "billing"]) found[name] = p.get(name);
}
