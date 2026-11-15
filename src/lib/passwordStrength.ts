/** 0–4: under 8 characters is 1; then a point each for mixed case, a number, a symbol and 14+ characters */
export function passwordStrength(p: string) {
  if (p.length < 8) return p.length ? 1 : 0;
  return Math.min(4, 1 + Number(/[a-z]/.test(p) && /[A-Z]/.test(p)) + Number(/\d/.test(p)) + Number(/[^A-Za-z0-9]/.test(p)) + Number(p.length >= 14));
}

export const STRENGTH_LABELS = ["", "Too short", "Okay", "Good", "Strong"];
