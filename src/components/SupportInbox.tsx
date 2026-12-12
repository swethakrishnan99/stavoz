import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowLeft, Bell, BellRing, LogOut, Search } from "lucide-react";
import LogoMark from "./Logo";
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
const TINTS = ["bg-[#FBE3DE] text-[#8A2A1B]", "bg-[#E3E8F4] text-navy", "bg-cream text-navy-700"];
const tintOf = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

/**
 * The Stavoz Support app's one screen (/support, its own installable app: src/support.tsx): every shop's chat
 * from the last 30 days, newest first, with unread counts, "typing…" and read ticks, like a messaging app.
 * Only the support agents get in (SUPPORT_AGENTS on the server). Notifications are turned on here.
 */
export default function SupportInbox({ onSignOut }: { onSignOut?: () => void }) {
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

  const open = (id: string | null) => navigate(id ? `/support?c=${encodeURIComponent(id)}` : "/support");

  if (agent !== true) return null; // src/support.tsx shows sign-in and "not for you" screens

  return (
    <main className="flex h-dvh bg-white">
      {/* The chats */}
      <section aria-label="Chats" className={`${selected ? "hidden lg:flex" : "flex"} flex-col w-full lg:w-[380px] lg:shrink-0 lg:border-r border-line min-h-0`}>
        <header className="bg-navy text-white px-4 pt-[max(14px,env(safe-area-inset-top))] pb-3">
          <div className="flex items-center gap-2.5">
            <LogoMark className="w-8 h-8" />
            <h1 className="flex-1 text-[19px] font-bold">
              Stavoz <span className="text-coral">Support</span>
            </h1>
            {status !== "open" && <span className="text-[12px] font-semibold text-navy-text">Connecting…</span>}
            {notify === "granted" ? (
              <BellRing className="w-5 h-5 text-navy-text" aria-label="Notifications on" />
            ) : (
              notify === "default" &&
              vapid && (
                <button type="button" onClick={() => void turnOnNotifications()} className="flex items-center gap-1 text-[13px] font-bold text-white cursor-pointer" title="Get a notification for each new message">
                  <Bell className="w-4 h-4" /> Notify me
                </button>
              )
            )}
            {onSignOut && (
              <button type="button" onClick={onSignOut} aria-label="Sign out" className="w-9 h-9 -mr-1.5 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer text-navy-text">
                <LogOut className="w-[18px] h-[18px]" />
              </button>
            )}
          </div>
          <label className="mt-3 flex items-center gap-2 rounded-[10px] bg-white/10 px-3 h-10">
            <Search className="w-4 h-4 text-navy-text" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" className="flex-1 bg-transparent text-[15px] text-white placeholder:text-navy-text focus:outline-none" />
          </label>
        </header>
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
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer border-b border-line ${c.id === selected ? "bg-cream" : "hover:bg-cream/60"}`}
                >
                  <span className={`relative w-12 h-12 rounded-full flex items-center justify-center text-[15px] font-bold shrink-0 ${tintOf(c.id)}`}>
                    {initials(c.business)}
                    {c.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-white" aria-label="Online" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className={`flex-1 truncate text-[15px] text-ink ${c.unread ? "font-bold" : "font-semibold"}`}>{c.business}</span>
                      <span className={`text-[12px] shrink-0 ${c.unread ? "text-accent font-bold" : "text-muted"}`}>{chatTime(c.lastAt)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`flex-1 truncate text-[14px] ${isTyping ? "text-accent italic" : "text-muted"}`}>
                        {isTyping ? "typing…" : `${c.lastFrom === "agent" ? "You: " : ""}${c.lastText}`}
                      </span>
                      {c.unread > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-white text-[12px] font-bold flex items-center justify-center">{c.unread}</span>}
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
            <header className="flex items-center gap-3 px-3 py-2.5 pt-[max(10px,env(safe-area-inset-top))] bg-navy text-white">
              <button type="button" onClick={() => open(null)} aria-label="Back to chats" className="lg:hidden w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <span className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-bold ${tintOf(current.id)}`}>{initials(current.business)}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{current.business}</span>
                <span className="block text-[13px] text-navy-text truncate">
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
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-8 bg-cream">
            <LogoMark className="w-14 h-14" />
            <p className="font-bold text-lg">Stavoz support</p>
            <p className="text-muted max-w-sm">Pick a chat to reply. Chats stay here for 30 days. You get a notification for each new message, and an email if it's unread for 10 minutes.</p>
          </div>
        )}
      </section>
    </main>
  );
}
