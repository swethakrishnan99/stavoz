import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowLeft, Bell, BellRing, MessageCircle, Search } from "lucide-react";
import ChatThread from "./ChatThread";
import { useAuth } from "../state/authContext";
import { useIsAgent } from "../lib/useIsAgent";
import { ChatSocket, canPush, chatTime, chatUrl, mergeMsgs, newCid, subscribePush, type ChatMsg, type ChatStatus, type ConvSummary, type ServerData } from "../lib/supportChat";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
const TINTS = ["bg-[#FAEEDA] text-[#633806]", "bg-[#E1F5EE] text-[#085041]", "bg-[#EEEDFE] text-[#3C3489]", "bg-[#FBEAF0] text-[#72243E]", "bg-[#E6F1FB] text-[#0C447C]"];
const tintOf = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

/**
 * Stavoz support's inbox (/support), like WhatsApp: every shop's chat from the last 30 days, newest first, with
 * unread counts, "typing…" and read ticks. Only the support agents can open it (SUPPORT_AGENTS on the server).
 * Notifications on this phone or computer are turned on here.
 */
export default function SupportInbox() {
  const auth = useAuth();
  const agent = useIsAgent();
  const location = useLocation();
  const navigate = useNavigate();
  const selected = new URLSearchParams(location.search).get("c");
  const [convs, setConvs] = useState<ConvSummary[]>([]);
  const [threads, setThreads] = useState<Record<string, ChatMsg[]>>({});
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const [status, setStatus] = useState<ChatStatus>("connecting");
  const [vapid, setVapid] = useState<string | null>(null);
  const [notify, setNotify] = useState<NotificationPermission | "unsupported">(() => (canPush() ? Notification.permission : "unsupported"));
  const [search, setSearch] = useState("");
  const socket = useRef<ChatSocket | null>(null);

  const upsert = (c: ConvSummary) => setConvs((prev) => [c, ...prev.filter((x) => x.id !== c.id)].sort((a, b) => b.lastAt - a.lastAt));
  const patch = (id: string, change: Partial<ConvSummary>) => setConvs((prev) => prev.map((c) => (c.id === id ? { ...c, ...change } : c)));

  /** A chat read up to now (the server stops at its last message) */
  const readChat = useCallback((conv: string) => {
    socket.current?.send({ t: "read", conv, upTo: Number.MAX_SAFE_INTEGER });
    setConvs((prev) => prev.map((c) => (c.id === conv ? { ...c, unread: 0 } : c)));
  }, []);
  const looking = (conv: string) => conv === selectedRef.current && document.visibilityState === "visible";

  const onData = useCallback((d: ServerData) => {
    const conv = String(d.conv ?? "");
    if (d.t === "hello") {
      setConvs(d.convs as ConvSummary[]);
      setVapid((d.vapid as string) ?? null);
    } else if (d.t === "conv") {
      const c = d.c as ConvSummary;
      upsert(looking(c.id) && c.unread ? { ...c, unread: 0 } : c);
    } else if (d.t === "msg" || d.t === "ack") {
      setThreads((prev) => (prev[conv] ? { ...prev, [conv]: mergeMsgs(prev[conv], [d.m as ChatMsg]) } : prev));
      if ((d.m as ChatMsg).from === "owner") {
        setTyping((prev) => ({ ...prev, [conv]: false }));
        if (looking(conv)) readChat(conv);
      }
    } else if (d.t === "history") {
      setThreads((prev) => ({ ...prev, [conv]: mergeMsgs(d.msgs as ChatMsg[], (prev[conv] ?? []).filter((m) => m.pending)) }));
      if (looking(conv)) readChat(conv);
    } else if (d.t === "typing") {
      setTyping((prev) => ({ ...prev, [conv]: true }));
      clearTimeout(timers.current[conv]);
      timers.current[conv] = setTimeout(() => setTyping((prev) => ({ ...prev, [conv]: false })), 5000);
    } else if (d.t === "read" && d.side === "owner") patch(conv, { ownerRead: Number(d.upTo) || 0 });
    else if (d.t === "presence" && conv) patch(conv, { online: !!d.online });
    else if (d.t === "push") setNotify(d.ok ? "granted" : Notification.permission);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readChat]);

  useEffect(() => {
    if (agent !== true) return;
    const s = new ChatSocket(chatUrl("/api/support/inbox"), () => auth.accessToken(), onData, setStatus);
    socket.current = s;
    s.start();
    return () => {
      s.stop();
      socket.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent, onData]);

  // Opening a chat loads its history (again after reconnecting)
  useEffect(() => {
    if (selected && status === "open") socket.current?.send({ t: "open", conv: selected });
  }, [selected, status]);

  const thread = selected ? (threads[selected] ?? []) : [];
  const current = convs.find((c) => c.id === selected) ?? null;

  // Coming back to the tab with a chat open: read
  useEffect(() => {
    const back = () => selected && current?.unread && document.visibilityState === "visible" && readChat(selected);
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [selected, current?.unread, readChat]);

  const unread = convs.reduce((n, c) => n + c.unread, 0);
  useEffect(() => {
    const was = document.title;
    document.title = unread ? `(${unread}) Support inbox · Stavoz` : "Support inbox · Stavoz";
    return () => {
      document.title = was;
    };
  }, [unread]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? convs.filter((c) => `${c.business} ${c.person} ${c.lastText}`.toLowerCase().includes(q)) : convs;
  }, [convs, search]);

  function send(text: string) {
    if (!selected) return;
    const cid = newCid();
    setThreads((prev) => ({ ...prev, [selected]: mergeMsgs(prev[selected] ?? [], [{ id: Number.MAX_SAFE_INTEGER, from: "agent", name: "Stavoz support", text, at: Date.now(), cid, pending: true }]) }));
    socket.current?.sendMessage({ t: "send", conv: selected, text, cid });
  }

  async function turnOnNotifications() {
    if (!vapid) return;
    const sub = await subscribePush(vapid).catch(() => null);
    setNotify(canPush() ? Notification.permission : "unsupported");
    if (sub) socket.current?.send({ t: "push", sub });
  }

  // Fill the screen below any banner (and above the phone's tab bar), so the reply box is always in view
  const box = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const nav = document.querySelector('nav[aria-label="App"]');
      const below = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().height : 0;
      setHeight(Math.max(320, window.innerHeight - el.getBoundingClientRect().top - window.scrollY - below));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [agent]);

  const open = (id: string | null) => navigate(id ? `/support?c=${encodeURIComponent(id)}` : "/support");

  if (agent === null) return <main className="p-8 text-muted">Loading…</main>;
  if (!agent)
    return (
      <main className="p-8 max-w-lg">
        <h1 className="text-2xl font-bold mb-2">Support inbox</h1>
        <p className="text-muted">This page is for Stavoz support. To ask us something, use Chat with us at the bottom right.</p>
      </main>
    );

  return (
    <main ref={box} style={height ? { height } : undefined} className="flex h-[calc(100dvh-84px)] md:h-dvh bg-white md:border-l md:border-line">
      {/* The chats */}
      <section aria-label="Chats" className={`${selected ? "hidden lg:flex" : "flex"} flex-col w-full lg:w-[360px] lg:shrink-0 lg:border-r border-line min-h-0`}>
        <header className="flex items-center gap-2 px-4 pt-4 pb-2">
          <h1 className="flex-1 text-[22px] font-bold">Chats</h1>
          <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${status === "open" ? "bg-[#E1F5EE] text-[#085041]" : "bg-warning-100 text-warning"}`}>
            {status === "open" ? "You're online" : "Connecting…"}
          </span>
          {notify === "granted" ? (
            <BellRing className="w-5 h-5 text-[#0F6E56]" aria-label="Notifications on" />
          ) : (
            notify === "default" &&
            vapid && (
              <button type="button" onClick={() => void turnOnNotifications()} className="flex items-center gap-1 text-[13px] font-bold text-[#0C447C] cursor-pointer" title="Get a notification for each new message">
                <Bell className="w-4 h-4" /> Notify me
              </button>
            )
          )}
        </header>
        <label className="mx-4 mb-2 flex items-center gap-2 rounded-full bg-page px-3.5 h-10">
          <Search className="w-4 h-4 text-muted" aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" className="flex-1 bg-transparent text-[15px] focus:outline-none" />
        </label>
        <ul className="flex-1 min-h-0 overflow-y-auto">
          {shown.length === 0 && <li className="px-6 py-10 text-center text-muted">{convs.length ? "No chats match." : "No chats yet. When a shop writes, it shows here."}</li>}
          {shown.map((c) => {
            const isTyping = !!typing[c.id];
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={c.id === selected ? "true" : undefined}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer border-b border-line/70 ${c.id === selected ? "bg-page" : "hover:bg-page/60"}`}
                >
                  <span className={`relative w-12 h-12 rounded-full flex items-center justify-center text-[15px] font-bold shrink-0 ${tintOf(c.id)}`}>
                    {initials(c.business)}
                    {c.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#1D9E75] ring-2 ring-white" aria-label="Online" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className={`flex-1 truncate text-[15px] ${c.unread ? "font-bold" : "font-semibold"}`}>{c.business}</span>
                      <span className={`text-[12px] shrink-0 ${c.unread ? "text-[#0F6E56] font-bold" : "text-muted"}`}>{chatTime(c.lastAt)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`flex-1 truncate text-[14px] ${isTyping ? "text-[#0F6E56] italic" : "text-muted"}`}>
                        {isTyping ? "typing…" : `${c.lastFrom === "agent" ? "You: " : ""}${c.lastText}`}
                      </span>
                      {c.unread > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#1D9E75] text-white text-[12px] font-bold flex items-center justify-center">{c.unread}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* The open chat */}
      <section aria-label={current ? `Chat with ${current.business}` : "Chat"} className={`${selected ? "flex" : "hidden lg:flex"} flex-1 min-w-0 flex-col min-h-0`}>
        {current ? (
          <>
            <header className="flex items-center gap-3 px-3 py-2.5 border-b border-line">
              <button type="button" onClick={() => open(null)} aria-label="Back to chats" className="lg:hidden w-10 h-10 rounded-full hover:bg-page flex items-center justify-center cursor-pointer">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <span className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-bold ${tintOf(current.id)}`}>{initials(current.business)}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{current.business}</span>
                <span className="block text-[13px] text-muted truncate">
                  {current.person} · {current.plan} · {typing[current.id] ? "typing…" : current.online ? "online" : "offline, gets your reply by notification and email"}
                </span>
              </span>
            </header>
            <ChatThread
              msgs={thread}
              me="agent"
              otherRead={current.ownerRead}
              typing={!!typing[current.id]}
              typingName={current.person.split(/[\s@]/)[0] || current.business}
              onSend={send}
              onTyping={() => socket.current?.send({ t: "typing", conv: current.id })}
              placeholder="Write a reply"
            />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-8 bg-[#F3F1EC]">
            <MessageCircle className="w-12 h-12 text-[#0F6E56]" aria-hidden="true" />
            <p className="font-bold text-lg">Stavoz support</p>
            <p className="text-muted max-w-sm">Pick a chat to reply. Chats stay here for 30 days. You get a notification for each new message, and an email if it's unread for 10 minutes.</p>
          </div>
        )}
      </section>
    </main>
  );
}
