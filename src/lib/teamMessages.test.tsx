import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";
import { teamMessagesOn } from "./teamMessages";
import type { TeamMember } from "../types";

const owner: TeamMember = { name: "Rosie Park", email: "rosie@example.com", role: "Owner" };
const priya: TeamMember = { name: "Priya Shah", email: "priya@example.com", role: "Staff" };

function ownShop(team: TeamMember[]) {
  localStorage.setItem("stocknest:v2:team", JSON.stringify(team));
  localStorage.setItem("stocknest:v2:me", JSON.stringify(owner.email));
}
const messagesInMenu = () => screen.queryAllByRole("button", { name: /^Messages/ }).length > 0;

describe("Team Messages", () => {
  it("is on once someone else has joined, unless the owner chose", () => {
    expect(teamMessagesOn({}, [owner])).toBe(false);
    expect(teamMessagesOn({}, [owner, { ...priya, pending: true }])).toBe(false);
    expect(teamMessagesOn({}, [owner, priya])).toBe(true);
    expect(teamMessagesOn({ teamMessages: "on" }, [owner])).toBe(true);
    expect(teamMessagesOn({ teamMessages: "off" }, [owner, priya])).toBe(false);
  });

  it("stays out of a one-person shop's menu until it's turned on in Settings", async () => {
    ownShop([owner]);
    renderApp(<App />, { route: "/settings/account", mode: "own" });
    expect(messagesInMenu()).toBe(false);
    expect(screen.getByText(/Off while it's just you/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: /Use Team Messages/ }));
    expect(messagesInMenu()).toBe(true);
  });

  it("is on by itself with a team, and the owner can turn it off", async () => {
    ownShop([owner, priya]);
    renderApp(<App />, { route: "/settings/account", mode: "own" });
    expect(messagesInMenu()).toBe(true);
    expect(screen.getByText(/On because your team has more than one person/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: /Use Team Messages/ }));
    expect(messagesInMenu()).toBe(false);
  });

  it("sends the Messages page to Settings while it's off", () => {
    ownShop([owner]);
    renderApp(<App />, { route: "/messages", mode: "own" });
    expect(screen.getByRole("switch", { name: /Use Team Messages/ })).not.toBeChecked();
  });
});
