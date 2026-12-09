import { screen } from "@testing-library/react";
import App from "../App";
import { renderApp } from "../test/render";
import { squareConnectUrl, squareStatus } from "../lib/squareApi";

describe("Square in Settings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks to save the business to the cloud first", () => {
    renderApp(<App />, { route: "/settings/apps?open=square" });
    const box = screen.getByRole("region", { name: "Square" });
    expect(box).toHaveTextContent("Sign in and save your business to the cloud first");
  });

  it("shows what happened on Square's page", () => {
    renderApp(<App />, { route: "/settings?square=taken" });
    expect(screen.getByRole("status")).toHaveTextContent("already connected to another Stavoz business");
  });
});

describe("talking to the Square server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("treats a missing server as not set up", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } })));
    expect(await squareStatus("b", "t")).toEqual({ configured: false });
  });

  it("sends the business and sign-in, and passes on the server's reason", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Only owners and managers can connect Square" }), { status: 403, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(squareConnectUrl("biz", "tok")).rejects.toThrow("Only owners and managers can connect Square");
    expect(fetch).toHaveBeenCalledWith("/api/square/connect", expect.objectContaining({ method: "POST", body: JSON.stringify({ businessId: "biz" }), headers: expect.objectContaining({ Authorization: "Bearer tok" }) }));
  });
});
