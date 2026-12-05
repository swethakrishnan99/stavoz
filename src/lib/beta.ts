// The free beta: every business gets Pro and nobody is charged until it ends.
// The server has the same date in worker/plan.ts; change both together.
export const BETA_ENDS = "2027-04-01T00:00:00-04:00"; // midnight in Toronto
export const BETA_END_DAY = "April 1, 2027";

export const inBeta = (now = Date.now()) => now < Date.parse(BETA_ENDS);

/** The beta, in one line */
export const BETA_LINE = `Free beta: every Pro feature is free until ${BETA_END_DAY}. No card needed.`;
/** What happens after it */
export const AFTER_BETA = "After that, keep Pro for CA$19 a month (US$19 in Shopify), or stay on the free plan. We'll remind you before the beta ends, and beta users get a founding discount.";
