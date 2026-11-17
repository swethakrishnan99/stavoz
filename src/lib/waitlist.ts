import { SUPABASE_KEY, SUPABASE_URL } from "./cloud/config";

export const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/** Adds an email to the Pro waiting list. Already on the list counts as done. */
export async function joinProList(raw: string): Promise<"ok" | "invalid" | "error"> {
  const email = raw.trim().toLowerCase();
  if (!isEmail(email) || email.length > 320) return "invalid";
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/pro_waitlist`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ email }),
    });
    return res.ok || res.status === 409 ? "ok" : "error";
  } catch {
    return "error";
  }
}
