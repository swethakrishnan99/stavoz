export type AccountStep = "signIn" | "signUp" | "forgot";

/** The address of each step, so sign-in and sign-up can be linked to directly */
export const AUTH_PATHS: Record<AccountStep, string> = { signIn: "/login", signUp: "/signup", forgot: "/forgot-password" };

export function isAuthPath(pathname: string) {
  return Object.values(AUTH_PATHS).includes(pathname);
}

export const STEP_TITLES: Record<AccountStep, { title: string; subtitle: string }> = {
  signIn: { title: "Welcome back", subtitle: "Sign in to see your stock." },
  signUp: { title: "Create your account", subtitle: "Free to start. Your stock syncs across your devices and team." },
  forgot: { title: "Reset your password", subtitle: "We'll email you a link" },
};
