import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, CheckCheck, Clock, SendHorizontal } from "lucide-react";
import type { ChatMsg } from "../lib/supportChat";

const dayOf = (at: number) => new Date(at).toDateString();
const timeOf = (at: number) => new Date(at).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\./g, "");
function dayLabel(at: number, now = Date.now()) {
  const days = Math.round((new Date(new Date(now).toDateString()).getTime() - new Date(dayOf(at)).getTime()) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : new Date(at).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric" });
}

interface Props {
  msgs: ChatMsg[];
  me: "owner" | "agent";
  /** The last message id the other side has read (blue ticks up to here) */
  otherRead: number;
  typing: boolean;
  typingName: string;
  onSend: (text: string) => void;
  onTyping: () => void;
  placeholder: string;
  empty?: React.ReactNode;
  disabled?: boolean;
}

/** Messages like a chat app (mine on the right, with ticks), and the box to write in. Enter sends. */
export default function ChatThread({ msgs, me, otherRead, typing, typingName, onSend, onTyping, placeholder, empty, disabled }: Props) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastTyped = useRef(0);

  // Stay at the newest message
  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs.length, typing]);

  // The box grows with the text, up to 5 lines
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);

  function send() {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText("");
    box.current?.focus();
  }

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div ref={list} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-1.5 bg-cream" aria-live="polite">
        {msgs.length === 0 && empty}
        {msgs.map((m, i) => {
          const mine = m.from === me;
          const newDay = i === 0 || dayOf(msgs[i - 1].at) !== dayOf(m.at);
          const seen = !m.pending && m.id <= otherRead;
          return (
            <div key={m.cid ?? m.id} className="flex flex-col">
              {newDay && <span className="self-center my-2 px-3 py-0.5 rounded-full bg-white border border-line text-[12px] font-semibold text-muted">{dayLabel(m.at)}</span>}
              <div className={`max-w-[82%] px-3 py-2 rounded-2xl text-[15px] leading-snug whitespace-pre-wrap break-words shadow-[0_1px_1px_rgba(0,0,0,.06)] ${mine ? "self-end bg-navy text-white rounded-br-md" : "self-start bg-white text-ink border border-line rounded-bl-md"}`}>
                {!mine && me === "owner" && m.name && i > 0 && msgs[i - 1].from !== m.from && <span className="block text-[12px] font-bold text-accent">{m.name}</span>}
                {m.text}
                <span className={`float-right ml-2 mt-1 -mb-0.5 inline-flex items-center gap-0.5 text-[11px] ${mine ? "text-navy-text" : "text-muted"}`}>
                  {timeOf(m.at)}
                  {mine &&
                    (m.pending ? (
                      <Clock className="w-3.5 h-3.5" aria-label="Sending" />
                    ) : seen ? (
                      <CheckCheck className="w-4 h-4 text-[#7FB2FF]" aria-label="Seen" />
                    ) : (
                      <Check className="w-4 h-4" aria-label="Sent" />
                    ))}
                </span>
              </div>
            </div>
          );
        })}
        {typing && <span className="self-start mt-1 px-3 py-1.5 rounded-2xl bg-white border border-line text-[13px] text-muted italic">{typingName} is typing…</span>}
      </div>
      <form
        className="flex items-end gap-2 px-3 py-2.5 border-t border-line bg-white"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          ref={box}
          value={text}
          rows={1}
          maxLength={2000}
          aria-label="Message"
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            if (Date.now() - lastTyped.current > 3000) {
              lastTyped.current = Date.now();
              onTyping();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          className="flex-1 resize-none rounded-[20px] border border-line bg-page px-4 py-2.5 text-[15px] leading-snug max-h-[132px] focus:outline-none focus:border-navy"
        />
        <button type="submit" aria-label="Send" disabled={!text.trim() || disabled} className="shrink-0 w-11 h-11 rounded-full bg-accent hover:bg-accent-800 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer">
          <SendHorizontal className="w-5 h-5" />
        </button>
      </form>
    </div>
  );
}
