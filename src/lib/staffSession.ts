// Stavoz's own staff login (Stavoz Support): email → 6-digit code → a session kept on this device for 30 days.
// Separate from shop accounts (worker/admin.ts).

const KEY = "stavoz-staff-session";

export const staffSession = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (session: string) => {
    try {
      localStorage.setItem(KEY, session);
    } catch {
      // private mode: signed in until the tab closes
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // nothing saved
    }
  },
};

async function post<T>(path: string, body: unknown, session?: string): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", ...(session && { Authorization: `Bearer ${session}` }) }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

/** Emails a sign-in code (only staff emails get one) */
export const askForCode = (email: string) => post<{ ok: true }>("/api/staff/code", { email });

/** Checks the code; a right one saves the session */
export async function signInWithCode(email: string, code: string) {
  const { session, email: who } = await post<{ session: string; email: string }>("/api/staff/verify", { email, code });
  staffSession.set(session);
  return who;
}

/** Who this device's session belongs to; null (and forgotten) if it no longer works */
export async function whoAmI(): Promise<string | null> {
  const session = staffSession.get();
  if (!session) return null;
  try {
    return (await post<{ email: string }>("/api/staff/me", {}, session)).email;
  } catch (e) {
    if (/sign in again/i.test((e as Error).message)) staffSession.clear();
    return null;
  }
}
