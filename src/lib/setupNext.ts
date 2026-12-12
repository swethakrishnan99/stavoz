// "Set up my business" while signed out goes to sign-up first. This remembers where they were heading,
// even across confirming their email in another tab, so they land on the setup form afterwards.
const KEY = "stocknest:v2:setupNext";

export function rememberSetupNext() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // storage blocked: they'll just land on the dashboard
  }
}

export function setupNextPending() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function forgetSetupNext() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing saved
  }
}

// Where to go once setup is done ("Invite your team" opens the Team card). Setup's page (/start) sends you there
// as soon as the business exists; going straight there from the button would race that.
let afterSetup: string | null = null;
export const setAfterSetup = (path: string | null) => {
  afterSetup = path;
};
export const pageAfterSetup = () => afterSetup ?? "/dashboard";
