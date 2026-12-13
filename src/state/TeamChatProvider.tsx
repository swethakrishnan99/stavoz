import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInventory } from "./inventoryContext";
import { useAuth } from "./authContext";
import { isEmbedded } from "../lib/embedded";
import { ChatSocket, canPush, chatUrl, newCid, subscribePush, type ChatStatus, type ServerData } from "../lib/supportChat";
import { TEAM } from "../lib/sampleData";
import { useTeamMessages } from "../lib/teamMessages";
import { Ctx, dmId, type Member, type TeamChat, type TeamConv, type TeamMsg } from "./teamChatContext";

// Team Messages for the whole app: one live connection (worker/team.ts) while signed in to your own business,
// so the unread count in the menu stays up to date on every page. The demo has sample chats instead.

const mergeIn = (list: TeamMsg[], incoming: TeamMsg[]) => {
  const out = [...list];
  for (const m of incoming) {
    const at = out.findIndex((x) => (m.cid && x.cid === m.cid) || (x.id === m.id && !x.pending));
    if (at >= 0) out[at] = m;
    else out.push(m);
  }
  return out.sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || a.id - b.id);
};

/** The demo bakery's sample chats */
function demoChats(now: number) {
  const [alex, priya] = TEAM.map((m) => ({ id: m.email, name: m.name, role: m.role }));
  const jordan = { id: "jordan@maplestreetbakery.ca", name: "Jordan Lee", role: "Manager" };
  const min = 60_000;
  const msgs: TeamMsg[] = [
    { id: 1, conv: "team", from: priya.id, name: priya.name, text: "Who's packing #1043 today? The customer wants it before Friday", at: now - 95 * min },
    { id: 2, conv: "team", from: alex.id, name: alex.name, text: "@Jordan can you take it? I'm at the market until 2", at: now - 90 * min },
    { id: 3, conv: "team", from: jordan.id, name: jordan.name, text: "On it 👍", at: now - 88 * min },
    { id: 4, conv: "team", from: jordan.id, name: jordan.name, text: "Packed #1043, label printed", at: now - 20 * min },
    { id: 5, conv: dmId(alex.id, priya.id), from: priya.id, name: priya.name, text: "Can I take Saturday off? My cousin's wedding", at: now - 45 * min },
    { id: 6, conv: "order:so-demo-4", from: alex.id, name: alex.name, text: "The customer said two rolls were squashed. Let's use more paper next time", at: now - 30 * 3600_000 },
    { id: 7, conv: "order:so-demo-4", from: jordan.id, name: jordan.name, text: "Got it, I'll add a divider in the box", at: now - 29 * 3600_000 },
    { id: 8, conv: "product:BKD-0006", from: jordan.id, name: jordan.name, text: "We sold out of cinnamon rolls by 11 again. Bake 2 more trays?", at: now - 3 * 86400_000 },
  ];
  const titles: Record<string, string> = { team: "Team", "order:so-demo-4": "Order #1038 · Aisha Khan", "product:BKD-0006": "Cinnamon roll" };
  const convs = [...new Set(msgs.map((m) => m.conv))].map((id): TeamConv => {
    const last = msgs.filter((m) => m.conv === id).at(-1)!;
    return {
      id,
      kind: id.split(":")[0] as TeamConv["kind"],
      title: titles[id] ?? "",
      lastAt: last.at,
      lastText: last.text,
      lastFrom: last.from,
      lastName: last.name,
      unread: id === "team" ? 2 : id.startsWith("dm:") ? 1 : 0,
    };
  });
  const threads: Record<string, TeamMsg[]> = {};
  for (const m of msgs) (threads[m.conv] ??= []).push(m);
  const reads: Record<string, Record<string, number>> = { team: { [alex.id]: 2, [priya.id]: 4, [jordan.id]: 4 }, "order:so-demo-4": { [alex.id]: 7, [jordan.id]: 7 } };
  return { me: alex.id, members: [alex, { ...priya, online: true }, { ...jordan, online: true }], convs, threads, reads };
}

export default function TeamChatProvider({ children }: { children: ReactNode }) {
  const { mode, cloud } = useInventory();
  const auth = useAuth();
  // Only for businesses with Team Messages on (a shop with staff): no connection for a one-person shop
  const { on } = useTeamMessages();
  const live = on && mode === "own" && !!cloud.businessId && auth.status === "signedIn" && !isEmbedded();
  const demo = mode === "demo";
  const [status, setStatus] = useState<ChatStatus>("connecting");
  const [me, setMe] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [convs, setConvs] = useState<TeamConv[]>([]);
  const [threads, setThreads] = useState<Record<string, TeamMsg[]>>({});
  const [reads, setReads] = useState<Record<string, Record<string, number>>>({});
  const [typing, setTyping] = useState<Record<string, string[]>>({});
  const [notify, setNotifyState] = useState<"all" | "mentions">("all");
  const [vapid, setVapid] = useState<string | null>(null);
  const [permission, setPermission] = useState(() => (canPush() ? Notification.permission : "unsupported"));
  const socket = useRef<ChatSocket | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const meRef = useRef("");

  // The demo's sample chats
  const [seeded, setSeeded] = useState(false);
  const [d] = useState(() => demoChats(Date.now()));
  if (demo && !seeded) {
    setSeeded(true);
    setMe(d.me);
    setMembers(d.members);
    setConvs(d.convs);
    setThreads(d.threads);
    setReads(d.reads);
    setStatus("open");
  }

  const upsert = (c: TeamConv) => setConvs((prev) => [c, ...prev.filter((x) => x.id !== c.id)].sort((a, b) => b.lastAt - a.lastAt));

  const onData = useCallback((d: ServerData) => {
    const conv = String(d.conv ?? "");
    if (d.t === "hello") {
      meRef.current = String(d.me);
      setMe(String(d.me));
      setMembers(d.members as Member[]);
      setConvs(d.convs as TeamConv[]);
      setNotifyState(d.notify === "mentions" ? "mentions" : "all");
      setVapid((d.vapid as string) ?? null);
    } else if (d.t === "conv") {
      if (d.c) upsert(d.c as TeamConv);
    } else if (d.t === "msg" || d.t === "ack") {
      const m = d.m as TeamMsg;
      setThreads((prev) => ({ ...prev, [conv]: mergeIn(prev[conv] ?? [], [m]) }));
      setTyping((prev) => ({ ...prev, [conv]: (prev[conv] ?? []).filter((u) => u !== m.from) }));
    } else if (d.t === "history") {
      setThreads((prev) => ({ ...prev, [conv]: mergeIn(d.msgs as TeamMsg[], (prev[conv] ?? []).filter((m) => m.pending)) }));
      setReads((prev) => ({ ...prev, [conv]: d.reads as Record<string, number> }));
    } else if (d.t === "read") {
      const user = String(d.user);
      setReads((prev) => ({ ...prev, [conv]: { ...prev[conv], [user]: Number(d.upTo) } }));
      if (user === meRef.current) setConvs((prev) => prev.map((c) => (c.id === conv ? { ...c, unread: 0 } : c)));
    } else if (d.t === "typing") {
      const user = String(d.user);
      setTyping((prev) => ({ ...prev, [conv]: [...new Set([...(prev[conv] ?? []), user])] }));
      const key = `${conv}|${user}`;
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(() => setTyping((prev) => ({ ...prev, [conv]: (prev[conv] ?? []).filter((u) => u !== user) })), 5000);
    } else if (d.t === "presence") setMembers((prev) => prev.map((m) => (m.id === d.user ? { ...m, online: !!d.online } : m)));
    else if (d.t === "push") setPermission(canPush() ? Notification.permission : "unsupported");
    else if (d.t === "error") {
      const cid = String(d.cid ?? "");
      setThreads((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, v.filter((m) => m.cid !== cid)])));
    }
  }, []);

  useEffect(() => {
    if (!live || !cloud.businessId) return;
    const s = new ChatSocket(chatUrl(`/api/team/chat?b=${encodeURIComponent(cloud.businessId)}`), () => auth.accessToken(), onData, setStatus);
    socket.current = s;
    s.start();
    return () => {
      s.stop();
      socket.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, cloud.businessId, onData]);

  const open = useCallback((conv: string) => socket.current?.send({ t: "open", conv }), []);

  const read = useCallback(
    (conv: string) => {
      setConvs((prev) => prev.map((c) => (c.id === conv && c.unread ? { ...c, unread: 0 } : c)));
      if (socket.current) socket.current.send({ t: "read", conv, upTo: Number.MAX_SAFE_INTEGER });
      else if (demo) {
        const last = threads[conv]?.at(-1)?.id ?? 0;
        setReads((prev) => ({ ...prev, [conv]: { ...prev[conv], [me]: last } }));
      }
    },
    [demo, threads, me]
  );

  const send = useCallback(
    (conv: string, text: string, title?: string) => {
      const cid = newCid();
      const self = members.find((m) => m.id === me);
      const now = Date.now();
      const kind = conv.split(":")[0] as TeamConv["kind"];
      if (demo) {
        // The demo has no server: the message is simply added
        const id = Math.max(0, ...Object.values(threads).flat().map((m) => m.id)) + 1;
        const m: TeamMsg = { id, conv, from: me, name: self?.name ?? "You", text, at: now, cid };
        setThreads((prev) => ({ ...prev, [conv]: mergeIn(prev[conv] ?? [], [m]) }));
        setReads((prev) => ({ ...prev, [conv]: { ...prev[conv], [me]: id } }));
        upsert({ id: conv, kind, title: convs.find((c) => c.id === conv)?.title || title || (kind === "team" ? "Team" : ""), lastAt: now, lastText: text, lastFrom: me, lastName: self?.name ?? "You", unread: 0 });
        return;
      }
      setThreads((prev) => ({ ...prev, [conv]: mergeIn(prev[conv] ?? [], [{ id: Number.MAX_SAFE_INTEGER, conv, from: me, name: self?.name ?? "You", text, at: now, cid, pending: true }]) }));
      socket.current?.sendMessage({ t: "send", conv, text, cid, ...(title && { title }) });
    },
    [demo, members, me, threads, convs]
  );

  const typed = useCallback((conv: string) => socket.current?.send({ t: "typing", conv }), []);

  const setNotify = useCallback((n: "all" | "mentions") => {
    setNotifyState(n);
    socket.current?.send({ t: "notify", notify: n });
  }, []);

  const turnOnPush = useCallback(async () => {
    if (!vapid) return;
    const sub = await subscribePush(vapid).catch(() => null);
    setPermission(canPush() ? Notification.permission : "unsupported");
    if (sub) socket.current?.send({ t: "push", sub });
  }, [vapid]);

  const value = useMemo<TeamChat>(
    () => ({
      live,
      status,
      me,
      members,
      convs,
      threads,
      reads,
      typing,
      notify,
      canNotify: permission === "default" && !!vapid,
      unread: convs.reduce((n, c) => n + c.unread, 0),
      open,
      send,
      read,
      typed,
      setNotify,
      turnOnPush,
    }),
    [live, status, me, members, convs, threads, reads, typing, notify, permission, vapid, open, send, read, typed, setNotify, turnOnPush]
  );
  return <Ctx.Provider value={live || demo ? value : null}>{children}</Ctx.Provider>;
}
