import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowLeft, Bell, BellRing, Package, PenSquare, Search, ShoppingBag, Truck, Users } from "lucide-react";
import ChatThread from "./ChatThread";
import Modal from "./Modal";
import { TeamText } from "./TeamText";
import { teamSuggestions } from "../lib/teamSuggest";
import { useInventory } from "../state/inventoryContext";
import { dmId, useTeamChat, type Member, type TeamConv } from "../state/teamChatContext";
import { chatTime } from "../lib/supportChat";
import type { SalesOrder } from "../types";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
const TINTS = ["bg-[#FBE3DE] text-[#8A2A1B]", "bg-[#E3E8F4] text-navy", "bg-cream text-navy-700"];
const tintOf = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
const KIND_ICON = { order: ShoppingBag, po: Truck, product: Package } as const;
type Tab = "all" | "people" | "records";

/**
 * Messages: the team's chats in Stavoz. The team group chat, one-to-one chats, and the chats on orders,
 * deliveries and products, live (TeamChatProvider), with unread counts, "typing…", "Seen by", @mentions and
 * #order links. Phones show the list, then one chat; computers show both side by side, and who's in the chat.
 */
export default function Messages() {
  const chat = useTeamChat();
  const { business, sales } = useInventory();
  const location = useLocation();
  const navigate = useNavigate();
  const selected = new URLSearchParams(location.search).get("c");
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [starting, setStarting] = useState(false);

  const me = chat?.me ?? "";
  const members = useMemo(() => chat?.members ?? [], [chat?.members]);
  const other = (conv: string) => members.find((m) => conv.startsWith("dm:") && conv.split(":").slice(1).includes(m.id) && m.id !== me);
  const teamName = `${business.name || "Your"} team`;
  const titleOf = (c: Pick<TeamConv, "id" | "kind" | "title">) => (c.kind === "team" ? teamName : c.kind === "dm" ? (other(c.id)?.name ?? "Someone who left") : c.title);

  // The team chat is always there, even before anyone writes in it
  const convs = useMemo(() => {
    const list = chat?.convs ?? [];
    return list.some((c) => c.id === "team") ? list : [{ id: "team", kind: "team" as const, title: "Team", lastAt: 0, lastText: "Say hello to your team", lastFrom: "", lastName: "", unread: 0 }, ...list];
  }, [chat?.convs]);

  const shown = convs.filter((c) => {
    if (tab === "people" && !(c.kind === "team" || c.kind === "dm")) return false;
    if (tab === "records" && (c.kind === "team" || c.kind === "dm")) return false;
    const q = search.trim().toLowerCase();
    return !q || `${titleOf(c)} ${c.lastText} ${c.lastName}`.toLowerCase().includes(q);
  });
  const people = shown.filter((c) => c.kind === "team" || c.kind === "dm");
  const records = shown.filter((c) => c.kind !== "team" && c.kind !== "dm");

  const current = selected ? (convs.find((c) => c.id === selected) ?? (selected.startsWith("dm:") ? { id: selected, kind: "dm" as const, title: "", lastAt: 0, lastText: "", lastFrom: "", lastName: "", unread: 0 } : null)) : null;
  const thread = selected ? (chat?.threads[selected] ?? []) : [];

  // Opening a chat loads its messages and reads them
  const open = chat?.open;
  const read = chat?.read;
  const status = chat?.status;
  const unreadHere = current?.unread ?? 0;
  useEffect(() => {
    if (selected && status === "open") open?.(selected);
  }, [selected, status, open]);
  useEffect(() => {
    if (selected && unreadHere && document.visibilityState === "visible") read?.(selected);
  }, [selected, unreadHere, thread.length, read]);

  // Fill the screen below any banner and above the phone's tab bar, so the message box is always in view
  const box = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const nav = document.querySelector('nav[aria-label="App"]');
      const below = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().height : 0;
      setHeight(Math.max(360, window.innerHeight - el.getBoundingClientRect().top - window.scrollY - below));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [chat !== null]);

  if (!chat)
    return (
      <main className="p-6 md:p-8 max-w-xl">
        <h1 className="text-2xl font-bold">Messages</h1>
        <p className="mt-2 text-muted">Chat with your team: one group chat for everyone, one-to-one chats, and a chat on each order, delivery and product. Sign in to your business to use it.</p>
      </main>
    );

  const go = (conv: string | null) => navigate(conv ? `/messages?c=${encodeURIComponent(conv)}` : "/messages");
  const openOrder = (o: SalesOrder) => navigate(`/orders?q=${encodeURIComponent(o.number)}`);
  const lastMine = [...thread].reverse().find((m) => m.from === me && !m.pending);
  const reads = (selected && chat.reads[selected]) || {};
  const seenBy = lastMine ? members.filter((m) => m.id !== me && (reads[m.id] ?? 0) >= lastMine.id).map((m) => m.name.split(/\s+/)[0]) : [];
  const typingNames = (selected ? (chat.typing[selected] ?? []) : []).map((id) => members.find((m) => m.id === id)?.name.split(/\s+/)[0]).filter(Boolean);
  const dmPerson = current?.kind === "dm" ? other(current.id) : undefined;
  // An order's card shows under the first message that mentions it, not every time
  const carded = new Map<string, number>();
  for (const m of thread) for (const t of m.text.match(/#\d{2,9}\b/g) ?? []) if (!carded.has(t.replace(/\D/g, ""))) carded.set(t.replace(/\D/g, ""), m.id);
  const cardHere = new Set(carded.values());

  const row = (c: TeamConv) => {
    const Icon = c.kind === "team" ? Users : c.kind === "dm" ? null : KIND_ICON[c.kind];
    const person = c.kind === "dm" ? other(c.id) : undefined;
    const typingHere = (chat.typing[c.id] ?? []).length > 0;
    return (
      <li key={c.id}>
        <button
          type="button"
          onClick={() => go(c.id)}
          aria-current={c.id === selected ? "true" : undefined}
          className={`w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer border-b border-line ${c.id === selected ? "bg-cream" : "hover:bg-cream/60"}`}
        >
          <span
            className={`relative w-12 h-12 flex items-center justify-center text-[15px] font-bold shrink-0 ${c.kind === "team" ? "rounded-full bg-navy text-white" : c.kind === "dm" ? `rounded-full ${tintOf(c.id)}` : "rounded-xl bg-cream text-navy"}`}
          >
            {Icon ? <Icon className="w-5 h-5" aria-hidden="true" /> : initials(person?.name ?? "?")}
            {person?.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-white" aria-label="Online" />}
          </span>
          <span className="flex-1 min-w-0">
            <span className="flex items-baseline gap-2">
              <span className={`flex-1 truncate text-[15px] text-ink ${c.unread ? "font-bold" : "font-semibold"}`}>{titleOf(c)}</span>
              {c.lastAt > 0 && <span className={`text-[12px] shrink-0 ${c.unread ? "text-accent font-bold" : "text-muted"}`}>{chatTime(c.lastAt)}</span>}
            </span>
            <span className="flex items-center gap-2">
              <span className={`flex-1 truncate text-[14px] ${typingHere ? "text-accent italic" : "text-muted"}`}>
                {typingHere ? "typing…" : c.lastFrom === me ? `You: ${c.lastText}` : c.lastFrom && c.kind !== "dm" ? `${c.lastName.split(/\s+/)[0]}: ${c.lastText}` : c.lastText}
              </span>
              {c.unread > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-white text-[12px] font-bold flex items-center justify-center">{c.unread}</span>}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <main ref={box} style={height ? { height } : undefined} className="flex h-[calc(100dvh-84px)] md:h-dvh bg-white md:border-l md:border-line">
      {/* The chats */}
      <section aria-label="Chats" className={`${selected ? "hidden lg:flex" : "flex"} flex-col w-full lg:w-[380px] lg:shrink-0 lg:border-r border-line min-h-0`}>
        <header className="px-4 pt-5 pb-3">
          <div className="flex items-center gap-2">
            <h1 className="flex-1 text-[24px] font-bold">Messages</h1>
            {chat.canNotify && (
              <button type="button" onClick={() => void chat.turnOnPush()} className="flex items-center gap-1 text-[13px] font-bold text-navy cursor-pointer" title="Get a notification on this device for new messages">
                <Bell className="w-4 h-4" /> Notify me
              </button>
            )}
            <button type="button" onClick={() => setStarting(true)} aria-label="New chat with someone" className="w-10 h-10 rounded-full bg-accent hover:bg-accent-800 text-white flex items-center justify-center cursor-pointer">
              <PenSquare className="w-[18px] h-[18px]" />
            </button>
          </div>
          <label className="mt-3 flex items-center gap-2 rounded-[10px] bg-cream px-3 h-10">
            <Search className="w-4 h-4 text-muted" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search messages" aria-label="Search messages" className="flex-1 bg-transparent text-[15px] focus:outline-none" />
          </label>
          <div role="tablist" aria-label="Show" className="mt-3 flex gap-1.5">
            {(
              [
                ["all", "All"],
                ["people", "People"],
                ["records", "Orders and products"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`px-3 h-8 rounded-full text-[13px] font-semibold cursor-pointer ${tab === key ? "bg-navy text-white" : "bg-cream text-muted hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        <ul className="flex-1 min-h-0 overflow-y-auto">
          {people.map(row)}
          {records.length > 0 && tab === "all" && <li className="px-4 pt-4 pb-1.5 text-[12px] font-bold tracking-wide text-muted">ORDERS AND PRODUCTS</li>}
          {records.map(row)}
          {shown.length === 0 && <li className="px-6 py-10 text-center text-muted">{tab === "records" ? "When someone writes on an order, a delivery or a product, it shows here." : "No chats match."}</li>}
        </ul>
      </section>

      {/* The open chat */}
      <section aria-label={current ? `Chat: ${titleOf(current)}` : "Chat"} className={`${selected ? "flex" : "hidden lg:flex"} flex-1 min-w-0 flex-col min-h-0`}>
        {current ? (
          <>
            <header className="flex items-center gap-3 px-3 py-2.5 pt-[max(10px,env(safe-area-inset-top))] bg-navy text-white">
              <button type="button" onClick={() => go(null)} aria-label="Back to chats" className="lg:hidden w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <span className={`w-10 h-10 flex items-center justify-center text-[14px] font-bold ${current.kind === "dm" ? `rounded-full ${tintOf(current.id)}` : "rounded-full bg-white/10"}`}>
                {current.kind === "team" ? <Users className="w-5 h-5" /> : current.kind === "dm" ? initials(dmPerson?.name ?? "?") : (() => {
                  const Icon = KIND_ICON[current.kind];
                  return <Icon className="w-5 h-5" />;
                })()}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{titleOf(current)}</span>
                <span className="block text-[13px] text-navy-text truncate">
                  {typingNames.length
                    ? `${typingNames.join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`
                    : current.kind === "dm"
                      ? dmPerson?.online
                        ? "online"
                        : (dmPerson?.role ?? "")
                      : members.map((m) => (m.id === me ? "You" : m.name.split(/\s+/)[0])).join(", ")}
                </span>
              </span>
            </header>
            <div className="flex flex-1 min-h-0">
              <ChatThread
                msgs={thread}
                me={me}
                otherRead={current.kind === "dm" && dmPerson ? (reads[dmPerson.id] ?? 0) : -1}
                typing={typingNames.length > 0 && current.kind === "dm"}
                typingName={typingNames[0] ?? ""}
                names={current.kind !== "dm"}
                seen={current.kind !== "dm" && seenBy.length ? `Seen by ${seenBy.join(", ")}` : undefined}
                renderText={(text, mine, id) => <TeamText text={text} mine={mine} sales={sales} members={members} onOpenOrder={openOrder} card={id !== undefined && cardHere.has(id)} />}
                suggest={(w) => teamSuggestions(w, members, me, sales)}
                onSend={(text) => chat.send(current.id, text)}
                onTyping={() => chat.typed(current.id)}
                placeholder={current.kind === "team" ? "Message the team" : current.kind === "dm" ? `Message ${dmPerson?.name.split(/\s+/)[0] ?? ""}` : "Write about this"}
                empty={<p className="self-center mt-8 text-center text-muted max-w-xs">{current.kind === "team" ? "Everyone in your business is in this chat. Type @ to mention someone, # to link an order." : "No messages yet. Say hello!"}</p>}
              />
              {current.kind === "team" && (
                <aside aria-label="Who's in this chat" className="hidden xl:block w-[280px] shrink-0 border-l border-line p-5 text-[14px] overflow-y-auto">
                  <h2 className="text-[16px] font-bold">{teamName}</h2>
                  <p className="mt-1 text-muted">Everyone in your business is in this chat.</p>
                  <ul className="mt-3 flex flex-col gap-1">
                    {members.map((m) => (
                      <li key={m.id} className="flex items-center gap-2.5 py-1.5">
                        <span className={`relative w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold ${tintOf(m.id)}`}>
                          {initials(m.name)}
                          {m.online && <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-white" />}
                        </span>
                        {m.name}
                        {m.id === me && " (you)"} <span className="text-muted">· {m.role}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 pt-4 border-t border-line">
                    <p className="font-semibold flex items-center gap-1.5">
                      <BellRing className="w-4 h-4" aria-hidden="true" /> Notify me about
                    </p>
                    {(
                      [
                        ["all", "Every message"],
                        ["mentions", "Only when someone @mentions me"],
                      ] as const
                    ).map(([v, label]) => (
                      <label key={v} className="mt-2 flex items-center gap-2 cursor-pointer">
                        <input type="radio" name="notify" checked={chat.notify === v} onChange={() => chat.setNotify(v)} />
                        {label}
                      </label>
                    ))}
                  </div>
                </aside>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-8 bg-cream">
            <Users className="w-12 h-12 text-navy" aria-hidden="true" />
            <p className="font-bold text-lg">Your team's messages</p>
            <p className="text-muted max-w-sm">Pick a chat, or start one with the red button. Type @ to mention someone and # to link an order.</p>
          </div>
        )}
      </section>

      {starting && <StartChat members={members.filter((m) => m.id !== me)} onPick={(m) => (setStarting(false), go(dmId(me, m.id)))} onClose={() => setStarting(false)} />}
    </main>
  );
}

function StartChat({ members, onPick, onClose }: { members: Member[]; onPick: (m: Member) => void; onClose: () => void }) {
  return (
    <Modal title="New chat" subtitle="Message someone on your team" onClose={onClose} maxWidth="sm:max-w-sm">
      <ul className="py-2">
        {members.length === 0 && <li className="px-5 py-6 text-muted">Invite your team in Settings, Team, to chat with them.</li>}
        {members.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onPick(m)} className="w-full flex items-center gap-3 px-5 py-3 text-left hover:bg-cream cursor-pointer">
              <span className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-bold ${tintOf(m.id)}`}>{initials(m.name)}</span>
              <span className="flex-1">
                <span className="block font-semibold">{m.name}</span>
                <span className="block text-[13px] text-muted">
                  {m.role}
                  {m.online ? " · online" : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
