import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { Bell, MessageCircle, Minus } from "lucide-react";
import ChatThread from "./ChatThread";
import { useScreenBox } from "../lib/useScreenBox";
import LogoMark from "./Logo";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { isEmbedded } from "../lib/embedded";
import { ChatSocket, canPush, chatUrl, mergeMsgs, newCid, subscribePush, type ChatMsg, type ChatStatus, type ServerData } from "../lib/supportChat";

const SUPPORT_EMAIL = "hello@stavoz.app";

/**
 * "Chat with us": the round button at the bottom right, with a red count of replies not read yet, and the chat
 * box it opens. Live (WebSocket) for signed-in shops; everyone else is asked to email. A reply while the box is
 * closed comes as a phone notification too, once they've allowed it. The chat starts fresh after 2 days quiet.
 */
export default function SupportChat() {
  const { mode, cloud } = useInventory();
  const auth = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get("chat") === "1");
  const live = mode === "own" && !!cloud.businessId && auth.status === "signedIn" && !isEmbedded();
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [status, setStatus] = useState<ChatStatus>("connecting");
  const [agentOnline, setAgentOnline] = useState(false);
  const [agentRead, setAgentRead] = useState(0);
  const [ownerRead, setOwnerRead] = useState(0);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const [vapid, setVapid] = useState<string | null>(null);
  const [notify, setNotify] = useState<NotificationPermission | "unsupported">(() => (canPush() ? Notification.permission : "unsupported"));
  const socket = useRef<ChatSocket | null>(null);
  // On a phone the chat fills the screen: its top bar and message box stay put, even with the keyboard open
  const screen = useScreenBox();
  const phone = typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches;

  // Opened from a notification or email (?chat=1)
  const [search, setSearch] = useState(location.search);
  if (search !== location.search) {
    setSearch(location.search);
    if (new URLSearchParams(location.search).get("chat") === "1") setOpen(true);
  }

  /** Everything up to now is read (the server stops at the last message) */
  const readAll = useCallback(() => {
    socket.current?.send({ t: "read", upTo: Number.MAX_SAFE_INTEGER });
    setOwnerRead(Number.MAX_SAFE_INTEGER - 1);
  }, []);

  const onData = useCallback((d: ServerData) => {
    if (d.t === "hello") {
      setMsgs((prev) => mergeMsgs(d.msgs as ChatMsg[], prev.filter((m) => m.pending)));
      setAgentOnline(!!d.agentOnline);
      setAgentRead(Number(d.agentRead) || 0);
      setOwnerRead(Number(d.ownerRead) || 0);
      setVapid((d.vapid as string) ?? null);
      if (openRef.current && document.visibilityState === "visible") readAll();
    } else if (d.t === "msg" || d.t === "ack") {
      const m = d.m as ChatMsg;
      setMsgs((prev) => mergeMsgs(prev, [m]));
      if (m.from === "agent") {
        setTyping(false);
        if (openRef.current && document.visibilityState === "visible") readAll();
      }
    } else if (d.t === "typing") {
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 5000);
    } else if (d.t === "read" && d.side === "agent") setAgentRead(Number(d.upTo) || 0);
    else if (d.t === "presence") setAgentOnline(!!d.agentOnline);
    else if (d.t === "error") setMsgs((prev) => prev.filter((m) => m.cid !== d.cid));
  }, [readAll]);

  useEffect(() => {
    if (!live || !cloud.businessId) return;
    const s = new ChatSocket(chatUrl(`/api/support/chat?b=${encodeURIComponent(cloud.businessId)}`), () => auth.accessToken(), onData, setStatus);
    socket.current = s;
    s.start();
    return () => {
      s.stop();
      socket.current = null;
    };
    // auth.accessToken is a fresh function each render; the connection only follows the business
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, cloud.businessId, onData]);

  const unread = useMemo(() => msgs.filter((m) => m.from === "agent" && !m.pending && m.id > ownerRead).length, [msgs, ownerRead]);

  // Coming back to the tab with the chat open: read
  useEffect(() => {
    const back = () => openRef.current && unread && document.visibilityState === "visible" && readAll();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [unread, readAll]);

  function send(text: string) {
    const cid = newCid();
    setMsgs((prev) => mergeMsgs(prev, [{ id: Number.MAX_SAFE_INTEGER, from: "owner", name: auth.user?.name || "You", text, at: Date.now(), cid, pending: true }]));
    socket.current?.sendMessage({ t: "send", text, cid });
  }

  async function turnOnNotifications() {
    if (!vapid) return;
    const sub = await subscribePush(vapid).catch(() => null);
    setNotify(canPush() ? Notification.permission : "unsupported");
    if (sub) socket.current?.send({ t: "push", sub });
  }

  if (mode === null || location.pathname === "/scan") return null;
  const lastFromMe = msgs.at(-1)?.from === "owner";

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            if (unread) readAll();
          }}
          aria-label={unread ? `Chat with us, ${unread} new ${unread === 1 ? "reply" : "replies"}` : "Chat with us"}
          className="fixed z-40 right-4 bottom-[calc(92px+env(safe-area-inset-bottom))] md:bottom-6 md:right-6 w-14 h-14 rounded-full bg-navy text-white shadow-[0_8px_24px_-6px_rgba(15,30,61,.45)] flex items-center justify-center cursor-pointer hover:bg-navy-700"
        >
          <MessageCircle className="w-7 h-7" />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-white text-[12px] font-bold flex items-center justify-center ring-2 ring-white">{unread > 9 ? "9+" : unread}</span>
          )}
        </button>
      )}
      {open && (
        <section
          role="dialog"
          aria-label="Chat with Stavoz support"
          style={phone ? { height: screen.height, transform: `translateY(${screen.top}px)`, bottom: "auto" } : undefined}
          className="fixed z-50 inset-0 md:inset-auto md:right-6 md:bottom-6 md:w-[380px] md:h-[min(600px,calc(100vh-48px))] flex flex-col bg-white md:rounded-2xl md:border md:border-line shadow-[0_24px_60px_-12px_rgba(15,30,61,.45)] overflow-hidden"
        >
          <header className="shrink-0 flex items-center gap-3 px-4 py-3 bg-navy text-white pt-[max(12px,env(safe-area-inset-top))]">
            <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><LogoMark className="w-7 h-7" /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold">Stavoz support</span>
              <span className="block text-[13px] text-navy-text">
                {!live ? "We answer by email" : status !== "open" ? "Connecting…" : agentOnline ? "Online" : "Usually replies within a day"}
              </span>
            </span>
            <button type="button" aria-label="Close chat" onClick={() => setOpen(false)} className="w-10 h-10 -mr-2 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer">
              <Minus className="w-5 h-5" />
            </button>
          </header>

          {!live ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
              <MessageCircle className="w-10 h-10 text-navy" aria-hidden="true" />
              <p className="font-bold text-lg">Questions? Email us</p>
              <p className="text-muted text-[15px]">
                Live chat is for shops with a Stavoz account. Email{" "}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-accent underline">
                  {SUPPORT_EMAIL}
                </a>{" "}
                and we'll get back to you.
              </p>
            </div>
          ) : (
            <>
              {notify === "default" && vapid && (
                <div className="flex items-center gap-2 px-4 py-2 bg-[#E6F1FB] text-[#0C447C] text-[13px]">
                  <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">Get a notification when we reply</span>
                  <button type="button" onClick={() => void turnOnNotifications()} className="font-bold underline cursor-pointer">
                    Turn on
                  </button>
                </div>
              )}
              {status === "offline" && <p className="px-4 py-1.5 bg-warning-100 text-warning text-[13px] font-semibold">No connection. Messages will send when you're back online.</p>}
              <ChatThread
                msgs={msgs}
                me="owner"
                otherRead={agentRead}
                typing={typing}
                typingName="Stavoz support"
                onSend={send}
                onTyping={() => socket.current?.send({ t: "typing" })}
                placeholder="Write a message"
                safeBottom
                empty={
                  <div className="self-start max-w-[85%] px-3 py-2 rounded-2xl rounded-bl-md bg-white text-[15px]">
                    Hi! Ask us anything about Stavoz: orders, stock, Shopify, your plan. We usually reply within a day.
                  </div>
                }
              />
              {lastFromMe && !agentOnline && !typing && (
                <p className="px-4 py-2 border-t border-line text-[13px] text-muted bg-white">We're not online right now. We'll reply here, and email you too, so you can close this.</p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
