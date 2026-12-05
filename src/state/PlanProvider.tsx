import { inBeta } from "../lib/beta";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { PlanContext, FREE_LIMITS, type Plan } from "./planContext";
import { planStatus, type PlanStatus } from "../lib/billingApi";
import { useAuth } from "./authContext";
import { savingAllowed } from "../lib/browserData";

const KEY = "stavoz.plan";

/** The last plan seen for this business, so Pro features don't flicker off while offline */
function saved(businessId: string | null): PlanStatus | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { businessId: string; status: PlanStatus } | null;
    return s && s.businessId === businessId ? s.status : null;
  } catch {
    return null;
  }
}

/**
 * The business's plan, from the server. The demo shows everything. A business only on this device
 * (no account) is on Free.
 */
export default function PlanProvider({ children, businessId, demo }: { children: ReactNode; businessId: string | null; demo: boolean }) {
  const auth = useAuth();
  // The plan seen for this business (a different business starts from what was saved for it)
  const [seen, setStatus] = useState<{ businessId: string | null; status: PlanStatus | null }>(() => ({ businessId, status: saved(businessId) }));
  const status = seen.businessId === businessId ? seen.status : saved(businessId);
  // Asking the server straight away when nothing was saved, so the page says "Checking…", not "can't check"
  const [loading, setLoading] = useState(() => !!businessId && !saved(businessId));

  const refresh = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    try {
      const token = await auth.accessToken();
      if (!token) return;
      const s = await planStatus(businessId, token);
      setStatus({ businessId, status: s });
      try {
        if (savingAllowed()) localStorage.setItem(KEY, JSON.stringify({ businessId, status: s }));
      } catch {
        // no storage: asked again next time
      }
    } catch {
      // offline, or no server here: keep what we knew
    } finally {
      setLoading(false);
    }
  }, [businessId, auth]);

  useEffect(() => {
    const t = setTimeout(() => void refresh(), 0);
    // A trial ending, or a payment from another device: check now and then
    const every = setInterval(() => document.visibilityState !== "hidden" && void refresh(), 15 * 60_000);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [businessId, refresh]);

  const value = useMemo(
    (): Plan => ({ pro: demo || inBeta() || !!status?.pro, status: businessId ? status : null, loading, limits: status?.limits ?? FREE_LIMITS, refresh }),
    [demo, status, businessId, loading, refresh]
  );
  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}
