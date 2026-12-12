import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronDown, MessageCircle } from "lucide-react";
import ChatThread from "./ChatThread";
import { TeamText } from "./TeamText";
import { teamSuggestions } from "../lib/teamSuggest";
import { useInventory } from "../state/inventoryContext";
import { useTeamChat } from "../state/teamChatContext";

/**
 * The team's chat on one order, delivery or product, right on it: "Chat on this order · 2". Opens to the
 * messages and a box to write in. The same chat is in Messages, under Orders and products.
 */
export default function RecordChat({ conv, title, what }: { conv: string; title: string; what: "order" | "delivery" | "product" }) {
  const chat = useTeamChat();
  const { sales } = useInventory();
  const navigate = useNavigate();
  const summary = chat?.convs.find((c) => c.id === conv);
  const msgs = chat?.threads[conv] ?? [];
  const [open, setOpen] = useState(false);
  const status = chat?.status;
  const load = chat?.open;
  const read = chat?.read;
  const unread = summary?.unread ?? 0;

  useEffect(() => {
    if (open && status === "open") load?.(conv);
  }, [open, status, load, conv]);
  useEffect(() => {
    if (open && unread) read?.(conv);
  }, [open, unread, msgs.length, read, conv]);

  if (!chat) return null;
  const count = msgs.length || (summary ? Math.max(1, unread) : 0);
  return (
    <div className="rounded-xl border border-line overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold hover:bg-cream cursor-pointer">
        <MessageCircle className="w-4 h-4" aria-hidden="true" />
        <span className="flex-1">
          Chat on this {what}
          {count > 0 && <span className="text-muted font-normal"> · {summary?.lastName ? `${summary.lastName.split(/\s+/)[0]}: ${summary.lastText}` : count}</span>}
        </span>
        {unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-accent text-white text-[11px] font-bold flex items-center justify-center">{unread}</span>}
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="flex flex-col h-[340px] border-t border-line">
          <ChatThread
            msgs={msgs}
            me={chat.me}
            otherRead={-1}
            typing={false}
            typingName=""
            names
            renderText={(text, mine) => <TeamText text={text} mine={mine} sales={sales} members={chat.members} onOpenOrder={(o) => navigate(`/orders?q=${encodeURIComponent(o.number)}`)} card={false} />}
            suggest={(w) => teamSuggestions(w, chat.members, chat.me, sales)}
            onSend={(text) => chat.send(conv, text, title)}
            onTyping={() => chat.typed(conv)}
            placeholder={`Write about this ${what}`}
            empty={<p className="self-center mt-6 text-center text-muted text-sm max-w-xs">Notes for your team about this {what}. Type @ to mention someone.</p>}
          />
        </div>
      )}
    </div>
  );
}
