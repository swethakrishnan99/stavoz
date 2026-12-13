import type { Business, TeamMember } from "../types";
import { useInventory } from "../state/inventoryContext";

/**
 * Team Messages is for shops with staff: a one-person shop has no one to message, so it stays out of the menu.
 * It's on when the owner chose it (at setup or in Settings), or by itself once someone else has joined the team,
 * unless the owner turned it off. It's free on every plan.
 */
export function teamMessagesOn(business: Pick<Business, "teamMessages">, team: TeamMember[]) {
  if (business.teamMessages) return business.teamMessages === "on";
  return team.filter((m) => !m.pending).length > 1;
}

/** Whether this business has Team Messages, and the owner's switch for it */
export function useTeamMessages() {
  const { business, team, mode, setBusiness } = useInventory();
  const on = mode === "demo" || teamMessagesOn(business, team);
  return {
    on,
    /** On by itself because someone joined, without the owner having chosen it */
    automatic: on && mode !== "demo" && !business.teamMessages,
    set: (next: boolean) => setBusiness({ ...business, teamMessages: next ? "on" : "off" }),
  };
}

/**
 * Messages just turned on by itself (someone joined) and nobody has written yet: the menu marks it "New" and,
 * on a phone, says who joined. Gone after the first message.
 */
export function useNewTeamMessages(chat: { live: boolean; convs: unknown[] } | null) {
  const { team, currentUser } = useInventory();
  const { automatic } = useTeamMessages();
  if (!automatic || !chat?.live || chat.convs.length) return null;
  const me = currentUser?.email.toLowerCase();
  const joined = team.filter((m) => !m.pending && m.email.toLowerCase() !== me).at(-1);
  return { title: joined ? `${joined.name.split(/\s+/)[0]} joined your team` : "Your team is here" };
}
