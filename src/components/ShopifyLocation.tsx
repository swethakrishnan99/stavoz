import { useEffect, useState } from "react";
import { Link } from "react-router";
import { MapPin } from "lucide-react";
import { useAuth } from "../state/authContext";
import { setShopifyLocation, shopifyLocations, type ShopifyLocation as Location } from "../lib/shopifyApi";

/**
 * Shopify card, connected: which of the store's locations Stavoz keeps stock at. A store with one location
 * just shows it; with several, owners and managers can choose (Stavoz's stock is sent there straight away).
 */
export default function ShopifyLocation({ businessId, manage, onChanged }: { businessId: string; manage: boolean; onChanged?: (message: string) => void }) {
  const auth = useAuth();
  const [list, setList] = useState<Location[] | null>(null);
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    auth
      .accessToken()
      .then(async (token) => {
        if (!token) return;
        const r = await shopifyLocations(businessId, token);
        if (!live) return;
        setList(r.locations);
        setCurrent(r.current);
      })
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [businessId, auth]);

  if (!list?.length) return null;
  const name = list.find((l) => l.id === current)?.name ?? "your store";

  async function choose(id: string) {
    if (id === current) return;
    setBusy(true);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token) throw new Error("Sign in again to continue.");
      const r = await setShopifyLocation(businessId, id, token);
      setCurrent(id);
      const to = list!.find((l) => l.id === id)?.name ?? "that location";
      onChanged?.(`Stock now goes to ${to}${r.sent ? `: sent ${r.sent} stock ${r.sent === 1 ? "level" : "levels"}` : ""}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {list.length > 1 && manage ? (
        <label className="flex flex-wrap items-center gap-2">
          <MapPin className="w-4 h-4 text-muted" aria-hidden="true" />
          <span className="font-semibold">Stock goes to</span>
          <select
            value={current}
            disabled={busy}
            onChange={(e) => void choose(e.target.value)}
            className="h-10 px-3 rounded-[10px] border border-input bg-white text-[15px] text-ink"
          >
            {list.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <span className="text-muted">in Shopify</span>
        </label>
      ) : (
        <p className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-muted" aria-hidden="true" />
          <span>
            Stock goes to <strong>{name}</strong> in Shopify
          </span>
        </p>
      )}
      <p className="text-muted">
        {list.length > 1 && `Your store has ${list.length} locations. Stavoz keeps stock at this one; the others aren't changed. `}
        <Link to="/help#shopify-location" className="font-semibold text-navy-700 underline underline-offset-2">
          How this works
        </Link>
      </p>
      {error && (
        <p role="alert" className="font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
