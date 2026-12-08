import { describe, it, expect, vi } from "vitest";
import { render, screen, act, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import App from "../App";
import InventoryProvider from "./InventoryProvider";
import { AuthContext, type Auth } from "./authContext";
import { memoryBackend } from "../lib/cloud/memoryBackend";

async function signedInWithBusiness() {
  const backend = memoryBackend({ id: "u1", name: "Swetha", email: "s@example.com" });
  const id = await backend.createBusiness("Green Water", "Swetha");
  await backend.push(id, [
    { collection: "settings", id: "business", data: { name: "Green Water", currency: "CAD · Canadian dollar", timeZone: "", defaultReorder: "5", type: "retail", categories: ["Fish"], customFields: [] } },
    { collection: "products", id: "FIS-0001", data: { id: "FIS-0001", name: "Neon tetra", initial: "N", tint: "#fff", cat: "Fish", loc: "Tank 1", qty: 30, unit: "fish", reorder: 10, unitCost: 1 } },
  ]);
  const f = vi.fn(async () => {});
  const auth = {
    enabled: true,
    status: "signedIn",
    user: { id: "u1", name: "Swetha", email: "s@example.com" },
    backend,
    hasTwoStep: false,
    signUp: f, signIn: f, signOut: f, sendPasswordReset: f, setNewPassword: f, verifyCode: f, startTwoStep: f, finishTwoStep: f, turnOffTwoStep: f,
  } as unknown as Auth;
  return { backend, auth };
}

function renderApp(auth: Auth, route = "/dashboard") {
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

describe("opening a business from the cloud", () => {
  it("shows the logo loading screen, never the demo, until the business has downloaded", async () => {
    const { backend, auth } = await signedInWithBusiness();
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const pull = backend.pull.bind(backend);
    vi.spyOn(backend, "pull").mockImplementation(async (...args) => {
      await gate;
      return pull(...args);
    });
    renderApp(auth);

    expect(await screen.findByText("Loading Green Water…")).toBeInTheDocument();
    expect(screen.queryByText(/demo bakery/)).not.toBeInTheDocument();
    expect(screen.queryByText("Maple Street Bakery")).not.toBeInTheDocument();

    await act(async () => release());
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getAllByText("Green Water").length).toBeGreaterThan(0);
    expect(screen.queryByText("Maple Street Bakery")).not.toBeInTheDocument();
  });

  it("reopened later: waits on the loading screen for the latest, instead of showing old numbers and jumping", async () => {
    const { backend, auth } = await signedInWithBusiness();
    const first = renderApp(auth);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    first.unmount();

    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const pull = backend.pull.bind(backend);
    vi.spyOn(backend, "pull").mockImplementation(async (...args) => {
      await gate;
      return pull(...args);
    });
    renderApp(auth);
    expect(await screen.findByText("Getting your stock ready…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Dashboard" })).not.toBeInTheDocument();
    await act(async () => release());
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("checking a saved sign-in on a device with a business: the loading screen, not the home page", async () => {
    const { auth } = await signedInWithBusiness();
    const first = renderApp(auth);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    first.unmount();
    renderApp({ ...auth, status: "loading", user: null } as unknown as Auth, "/");
    expect(screen.getByRole("status")).toHaveTextContent("Stavoz");
    expect(screen.queryByRole("link", { name: /pricing/i })).not.toBeInTheDocument();
  });

  it("doesn't keep calling the server while nothing changes", async () => {
    const { backend, auth } = await signedInWithBusiness();
    renderApp(auth);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    await act(async () => new Promise((r) => setTimeout(r, 2500))); // let the first rounds settle
    const pull = vi.spyOn(backend, "pull");
    const members = vi.spyOn(backend, "members");
    await act(async () => new Promise((r) => setTimeout(r, 4000)));
    expect(pull).not.toHaveBeenCalled(); // next check is 30 seconds after the last
    expect(members).not.toHaveBeenCalled();
  }, 15000);

  it("doesn't keep sending a business with no categories or products (the cloud re-sorts every record's fields)", async () => {
    const backend = memoryBackend({ id: "u1", name: "Swetha", email: "s@example.com" });
    const id = await backend.createBusiness("Test store", "Swetha");
    await backend.push(id, [{ collection: "settings", id: "business", data: { name: "Test store", currency: "CAD · Canadian dollar", timeZone: "", defaultReorder: "5", type: "retail", categories: [], customFields: [] } }]);
    const { auth } = await signedInWithBusiness();
    renderApp({ ...auth, backend } as Auth);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    await act(async () => new Promise((r) => setTimeout(r, 5000))); // the first rounds, and the one-time tidy-up
    const push = vi.spyOn(backend, "push");
    await act(async () => new Promise((r) => setTimeout(r, 5000)));
    expect(push).not.toHaveBeenCalled();
  }, 20000);

  it("lets the owner choose how often to check for the team's changes, 5 minutes by default", async () => {
    const { backend, auth } = await signedInWithBusiness();
    render(
      <MemoryRouter initialEntries={["/settings/account"]}>
        <AuthContext.Provider value={auth}>
          <InventoryProvider>
            <App />
          </InventoryProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    );
    const account = await screen.findByRole("region", { name: "Account and sync" }, { timeout: 4000 });
    const choice = await within(account).findByLabelText("Check for your team's changes");
    expect(choice).toHaveValue("300");
    expect(within(account).getByText(/Saves phone data and battery/)).toBeInTheDocument();

    await userEvent.selectOptions(choice, "30");
    expect(within(account).getByText(/Best for busy shops/)).toBeInTheDocument();
    // saved with the business, so the whole team uses it
    await act(async () => new Promise((r) => setTimeout(r, 2500)));
    const { records } = await backend.pull((await backend.myBusinesses())[0].id, null);
    const settings = records.find((r) => r.collection === "settings" && r.id === "business")!.data as { syncEvery?: number };
    expect(settings.syncEvery).toBe(30);

    // manual: only when asked
    await userEvent.selectOptions(choice, "0");
    expect(choice).toHaveValue("0");
    expect(within(account).getByText(/only when you open the app or tap Sync now\. Your own changes are still sent right away/)).toBeInTheDocument();
  }, 15000);
});
