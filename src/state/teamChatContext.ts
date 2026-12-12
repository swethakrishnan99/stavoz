import { createContext, useContext } from "react";
import type { ChatStatus } from "../lib/supportChat";

// Team Messages' shared state (TeamChatProvider fills it in); null when Messages isn't available here

export interface Member {
  id: string;
  name: string;
  role: string;
  online?: boolean;
}
export interface TeamMsg {
  id: number;
  conv: string;
  from: string;
  name: string;
  text: string;
  at: number;
  cid?: string;
  pending?: boolean;
}
export interface TeamConv {
  id: string;
  kind: "team" | "dm" | "order" | "po" | "product";
  title: string;
  lastAt: number;
  lastText: string;
  lastFrom: string;
  lastName: string;
  unread: number;
}

export interface TeamChat {
  live: boolean; // a real connection (not the demo's sample chats)
  status: ChatStatus;
  me: string;
  members: Member[];
  convs: TeamConv[];
  threads: Record<string, TeamMsg[]>;
  reads: Record<string, Record<string, number>>;
  typing: Record<string, string[]>; // conv → who's typing
  notify: "all" | "mentions";
  canNotify: boolean;
  unread: number;
  open: (conv: string) => void;
  send: (conv: string, text: string, title?: string) => void;
  read: (conv: string) => void;
  typed: (conv: string) => void;
  setNotify: (notify: "all" | "mentions") => void;
  turnOnPush: () => Promise<void>;
}


export const Ctx = createContext<TeamChat | null>(null);
export const useTeamChat = () => useContext(Ctx);

/** The one-to-one chat between two people: the same id whoever starts it (as on the server) */
export const dmId = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
