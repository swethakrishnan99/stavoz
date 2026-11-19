import { createContext, useContext } from "react";
import type { PlanStatus } from "../lib/billingApi";

export const FREE_LIMITS = { products: 500, team: 3 };

export interface Plan {
  /** Pro features are on (also in the demo, which shows everything) */
  pro: boolean;
  /** What the server said (null when not saved to the cloud, or not known yet) */
  status: PlanStatus | null;
  loading: boolean;
  limits: { products: number; team: number };
  refresh: () => Promise<void>;
}

export const PlanContext = createContext<Plan>({ pro: true, status: null, loading: false, limits: FREE_LIMITS, refresh: async () => {} });

/** The business's plan. Outside PlanProvider (tests, the demo) everything is on. */
export const usePlan = () => useContext(PlanContext);
