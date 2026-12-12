import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { render } from "@testing-library/react";
import { useMemo, useState } from "react";
import { MemoryRouter } from "react-router";
import App from "../App";
import InventoryProvider from "../state/InventoryProvider";
import { AuthContext, type Auth } from "../state/authContext";
import { memoryBackend } from "../lib/cloud/memoryBackend";
import { allowSavingAgain, reloadAt } from "../lib/browserData";

// Reloading isn't possible in tests; check where it would go instead
vi.mock("../lib/browserData", async (original) => ({ ...(await original<typeof import("../lib/browserData")>()), reloadAt: vi.fn() }));

function fakeAuth(over: Partial<Auth> = {}): Auth {
  const backend = memoryBackend({ id: "u1", email: "rosie@example.com", name: "Rosie Lee" });
  return {
    status: "signedIn",
    enabled: true,
    backend,
    user: { id: "u1", email: "rosie@example.com", name: "Rosie Lee" },
    hasTwoStep: false,
    signUp: vi.fn(async () => ({ needsConfirmation: true })),
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    sendPasswordReset: vi.fn(async () => {}),
    setNewPassword: vi.fn(async () => {}),
    verifyCode: vi.fn(async () => {}),
    startTwoStep: vi.fn(async () => ({ factorId: "f1", qrCode: "<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "ABC123" })),
    finishTwoStep: vi.fn(async () => {}),
    accessToken: vi.fn(async () => "token-u1"),
    turnOffTwoStep: vi.fn(async () => {}),
    ...over,
  };
}

function renderWith(auth: Auth, route = "/settings/account", mode: string | null = "own") {
  if (mode) localStorage.setItem("stocknest:v2:mode", JSON.stringify(mode));
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthContext.Provider value={auth}>
        <InventoryProvider>
          <App />
        </InventoryProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  );
}

/** Signed in, and signing out really signs out, like the real auth does */
function renderSigningOut(route: string, mode: "own" | "demo" = "own", base: Auth = fakeAuth()) {
  const signOut = vi.fn();
  function Harness() {
    const [signedIn, setSignedIn] = useState(true);
    const auth = useMemo(
      () =>
        signedIn
          ? { ...base, signOut: vi.fn(async () => { signOut(); setSignedIn(false); }) }
          : { ...base, status: "signedOut" as const, user: null },
      [signedIn]
    );
    return (
      <AuthContext.Provider value={auth}>
        <InventoryProvider>
          <App />
        </InventoryProvider>
      </AuthContext.Provider>
    );
  }
  localStorage.setItem("stocknest:v2:mode", JSON.stringify(mode));
  render(
    <MemoryRouter initialEntries={[route]}>
      <Harness />
    </MemoryRouter>
  );
  return signOut;
}

describe("account and sync", () => {
  afterEach(() => {
    allowSavingAgain();
    vi.mocked(reloadAt).mockClear();
  });

  it("is hidden when the build has no cloud", () => {
    renderWith(fakeAuth({ status: "off", enabled: false, backend: null, user: null }));
    expect(screen.queryByRole("heading", { name: "Account and sync" })).not.toBeInTheDocument();
  });

  it("opens the create-account page when signed out", async () => {
    const auth = fakeAuth({ status: "signedOut", user: null });
    renderWith(auth);
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "rosie@example.com");
    await userEvent.type(screen.getByLabelText(/^Password/), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByRole("alert")).toHaveTextContent("at least 8 characters");
    await userEvent.type(screen.getByLabelText(/^Password/), "1234567");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(auth.signUp).toHaveBeenCalledWith("rosie@example.com", "short1234567", "");
    expect(screen.getByRole("status")).toHaveTextContent("We sent a link to rosie@example.com");
  });

  it("signs in on the sign-in page and opens the app", async () => {
    const auth = fakeAuth({ status: "signedOut", user: null });
    renderWith(auth, "/login");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "rosie@example.com");
    await userEvent.type(screen.getByLabelText(/^Password/), "long enough");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(auth.signIn).toHaveBeenCalledWith("rosie@example.com", "long enough");
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("shows and hides the password, rates its strength, and offers the demo", async () => {
    renderWith(fakeAuth({ status: "signedOut", user: null }), "/signup", null);
    const password = screen.getByLabelText("Password");
    await userEvent.type(password, "abc");
    expect(screen.getByText("Too short")).toBeInTheDocument();
    await userEvent.type(password, "defG1!xy");
    expect(screen.getByText("Strong")).toBeInTheDocument();
    expect(password).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Try the demo bakery instead" }));
    expect(screen.getByText("You're looking at a demo bakery with sample data.")).toBeInTheDocument();
  });

  it("asks a signed-out person to create an account before setting up, then opens setup", async () => {
    const auth = fakeAuth({ status: "signedOut", user: null, signUp: vi.fn(async () => ({ needsConfirmation: false })) });
    renderWith(auth, "/dashboard", "demo");
    await userEvent.click(screen.getByRole("button", { name: "Set up my business" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByText(/Create a free account to set up your business/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "rosie@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "long enough");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "Set up your business" })).toBeInTheDocument();
    // Forgotten once setup opens (right after it shows, which can take a moment on a slow computer)
    await waitFor(() => expect(localStorage.getItem("stocknest:v2:setupNext")).toBeNull());
  });

  it("offers the demo, not a way around signing up, when setting up", async () => {
    renderWith(fakeAuth({ status: "signedOut", user: null }), "/", null);
    await userEvent.click(screen.getByRole("button", { name: "Start free" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /without an account/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try the demo bakery instead" }));
    expect(screen.getByText("You're looking at a demo bakery with sample data.")).toBeInTheDocument();
  });

  it("on the home page, offers Sign in and Try it free (not Open app) when signed out, even with the demo saved", async () => {
    renderWith(fakeAuth({ status: "signedOut", user: null }), "/", "demo");
    const nav = screen.getByRole("navigation", { name: "Home" });
    expect(within(nav).queryByRole("button", { name: "Open app" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole("button", { name: "Try it free" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
  });

  it("goes straight to setup when already signed in", async () => {
    renderWith(fakeAuth(), "/dashboard", "demo");
    await userEvent.click(await screen.findByRole("button", { name: "Set up my business" }));
    expect(screen.getByRole("heading", { name: "Set up your business" })).toBeInTheDocument();
  });

  it("goes back to the home page from the sign-in and sign-up pages", async () => {
    renderWith(fakeAuth({ status: "signedOut", user: null }), "/signup");
    await userEvent.click(screen.getByRole("button", { name: "Back to home" }));
    expect(screen.getByRole("heading", { name: "Know what's on your shelves. Reorder before you run out." })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Sign in" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Stavoz home page" }));
    expect(screen.getByRole("button", { name: "See the demo" })).toBeInTheDocument();
  });

  it("moves between sign in, create account and forgot password", async () => {
    renderWith(fakeAuth({ status: "signedOut", user: null }), "/login");
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("signs out from the sidebar and shows the sign-in page", async () => {
    const signOut = renderSigningOut("/dashboard", "demo");
    const sidebar = screen.getByRole("complementary");
    await userEvent.click(within(sidebar).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(reloadAt).toHaveBeenCalledWith("/login"));
    expect(signOut).toHaveBeenCalled();
  });

  it("signs out from Settings and shows the sign-in page", async () => {
    const signOut = renderSigningOut("/settings/account", "demo");
    const account = screen.getByRole("region", { name: "Account and sync" });
    await userEvent.click(within(account).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(reloadAt).toHaveBeenCalledWith("/login"));
    expect(signOut).toHaveBeenCalled();
  });

  it("goes from the home page straight to the app when signed in", () => {
    renderWith(fakeAuth(), "/");
    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("skips the sign-in page when already signed in", () => {
    renderWith(fakeAuth(), "/login");
    expect(screen.queryByRole("heading", { name: "Welcome back" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("uploads this device's business and keeps it synced", async () => {
    const auth = fakeAuth();
    renderWith(auth, "/settings/account", null);
    // start a business of her own first
    await userEvent.click(await screen.findByRole("button", { name: /Set up my business/ }));
    await userEvent.type(screen.getByLabelText("Business name"), "Rosie's Gifts");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: /Just me/ }));
    await userEvent.click(screen.getByRole("button", { name: "Start using Stavoz" }));
    // signed in, so it goes to the cloud straight away
    await waitFor(() => expect(screen.getByText("Synced")).toBeInTheDocument(), { timeout: 4000 });
    const backend = auth.backend as ReturnType<typeof memoryBackend>;
    const stored = backend.businesses.get("biz-1")!;
    expect(stored.name).toBe("Rosie's Gifts");
    expect((stored.rows.get("settings/business")!.data as { name: string }).name).toBe("Rosie's Gifts");
    expect(stored.rows.has("locations/Pantry")).toBe(true);
  });

  it("asks for the two-step code before showing anything", async () => {
    const auth = fakeAuth({ status: "needsCode" });
    renderWith(auth, "/dashboard");
    expect(screen.getByRole("dialog", { name: "Enter your code" })).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText("000000"), "12ab3456");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(auth.verifyCode).toHaveBeenCalledWith("123456");
  });

  it("sets up two-step login with a QR code", async () => {
    const auth = fakeAuth();
    renderWith(auth);
    const account = screen.getByRole("region", { name: "Account and sync" });
    await userEvent.click(within(account).getByRole("button", { name: "Turn on" }));
    await userEvent.click(screen.getByRole("button", { name: "Set it up" }));
    expect(screen.getByRole("img", { name: /QR code/ })).toBeInTheDocument();
    expect(screen.getByText("ABC123")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Code from the app"), "654321");
    await userEvent.click(within(screen.getByRole("dialog", { name: "Turn on two-step login" })).getByRole("button", { name: "Turn on" }));
    expect(auth.finishTwoStep).toHaveBeenCalledWith("f1", "654321");
  });

  it("opens the person's business on a device that only has the demo", async () => {
    const auth = fakeAuth();
    const backend = auth.backend as ReturnType<typeof memoryBackend>;
    const id = await backend.createBusiness("Green Water Aquatics", "Swetha");
    await backend.push(id, [
      { collection: "settings", id: "business", data: { name: "Green Water Aquatics", currency: "CAD · Canadian dollar", timeZone: "", defaultReorder: "5", type: "retail", categories: ["Fish"] } },
      { collection: "products", id: "FIS-0001", data: { id: "FIS-0001", name: "Neon tetra", initial: "N", tint: "#fff", cat: "Fish", loc: "Tank 1", qty: 30, unit: "fish", reorder: 10, unitCost: 1 } },
    ]);
    renderWith(auth, "/products", "demo");
    expect(await screen.findByText("Neon tetra", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByText(/demo bakery/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Green Water Aquatics").length).toBeGreaterThan(0);
  });

  it("erases everything saved in the browser on sign-out", async () => {
    const base = fakeAuth();
    const backend = base.backend as ReturnType<typeof memoryBackend>;
    const id = await backend.createBusiness("Green Water Aquatics", "Swetha");
    await backend.push(id, [
      { collection: "settings", id: "business", data: { name: "Green Water Aquatics", currency: "CAD · Canadian dollar", timeZone: "", defaultReorder: "5", type: "retail", categories: ["Fish"] } },
      { collection: "products", id: "FIS-0001", data: { id: "FIS-0001", name: "Neon tetra", initial: "N", tint: "#fff", cat: "Fish", loc: "Tank 1", qty: 30, unit: "fish", reorder: 10, unitCost: 1 } },
    ]);
    localStorage.setItem("sb-test-auth-token", "session");
    renderSigningOut("/settings/account", "demo", base);
    // the demo is replaced: a loading screen, then the business
    expect(await screen.findByText("Loading Green Water Aquatics…")).toBeInTheDocument();
    expect(await screen.findByText(/Green Water Aquatics stays safe in the cloud/, {}, { timeout: 4000 })).toBeInTheDocument();
    const account = screen.getByRole("region", { name: "Account and sync" });
    await userEvent.click(within(account).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(reloadAt).toHaveBeenCalledWith("/login"));
    expect(Object.keys(localStorage).filter((k) => k.startsWith("stocknest:") || k.startsWith("sb-"))).toEqual([]);
  });

  it("offers to upload a business that's only on this device before signing out", async () => {
    const base = fakeAuth();
    renderSigningOut("/settings/account", "own", base);
    const account = screen.getByRole("region", { name: "Account and sync" });
    await userEvent.click(within(account).getByRole("button", { name: "Sign out" }));
    const ask = screen.getByRole("dialog", { name: "Upload before signing out?" });
    expect(reloadAt).not.toHaveBeenCalled();

    // Cancel keeps everything
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem("stocknest:v2:mode")).toBe(JSON.stringify("own"));

    // Upload, then sign out
    await userEvent.click(within(account).getByRole("button", { name: "Sign out" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Upload before signing out?" })).getByRole("button", { name: "Upload and sign out" }));
    await waitFor(() => expect(reloadAt).toHaveBeenCalledWith("/login"));
    const backend = base.backend as ReturnType<typeof memoryBackend>;
    expect([...backend.businesses.values()].map((b) => b.name)).toEqual(["Maple Street Bakery"]);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("stocknest:"))).toEqual([]);
  });

  it("can sign out without uploading", async () => {
    const base = fakeAuth();
    renderSigningOut("/settings/account", "own", base);
    await userEvent.click(within(screen.getByRole("region", { name: "Account and sync" })).getByRole("button", { name: "Sign out" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Upload before signing out?" })).getByRole("button", { name: "Sign out without uploading" }));
    await waitFor(() => expect(reloadAt).toHaveBeenCalledWith("/login"));
    expect((base.backend as ReturnType<typeof memoryBackend>).businesses.size).toBe(0);
  });
});
