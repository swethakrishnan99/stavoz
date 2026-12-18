import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, CheckCheck, Clock, SendHorizontal } from "lucide-react";

/** A message as the thread shows it (support chat and team Messages) */
export interface ThreadMsg {
  id: number;
  from: string;
  name: string;
  text: string;
  at: number;
  cid?: string;
  pending?: boolean;
}

/** A suggestion while typing @name or #order */
export interface Suggestion {
  key: string;
  label: ReactNode;
  insert: string;
}

const NAME_TONES = ["text-accent", "text-navy-700", "text-success", "text-[#7A4CB0]", "text-warning"];
const dayOf = (at: number) => new Date(at).toDateString();
const timeOf = (at: number) => new Date(at).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" }).replace(/\./g, "");
/** Long messages (a pasted screen, a log) are cut to this many lines with "Show more" */
const LONG_LINES = 8;
const isLong = (text: string) => text.split("\n").length > LONG_LINES + 2 || text.length > 600;
function dayLabel(at: number, now = Date.now()) {
  const days = Math.round((new Date(new Date(now).toDateString()).getTime() - new Date(dayOf(at)).getTime()) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : new Date(at).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric" });
}

interface Props {
  msgs: ThreadMsg[];
  /** Whose messages go on the right */
  me: string;
  /** The last message id the other side has read (blue ticks up to here) */
  otherRead: number;
  typing: boolean;
  typingName: string;
  onSend: (text: string) => void;
  onTyping: () => void;
  placeholder: string;
  empty?: ReactNode;
  disabled?: boolean;
  /** Show who wrote each message (group chats) */
  names?: boolean;
  /** How a message's text shows (links for #orders, highlighted @names) */
  renderText?: (text: string, mine: boolean, id?: number) => ReactNode;
  /** Under the last message I sent: "Seen by …" */
  seen?: string;
  /** Suggestions for the word being typed, when it starts with @ or # */
  suggest?: (word: string) => Suggestion[];
  /** Full-screen on a phone: keep the message box clear of the iPhone's home bar */
  safeBottom?: boolean;
}

/** Phones and tablets: the keyboard's return key makes a new line, and the send button sends (as in WhatsApp) */
const touch = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

/** Messages like a chat app (mine on the right, with ticks), and the box to write in. Enter sends on a computer; on a phone it's a new line. */
export default function ChatThread({ msgs, me, otherRead, typing, typingName, onSend, onTyping, placeholder, empty, disabled, names, renderText, seen, suggest, safeBottom }: Props) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastTyped = useRef(0);
  const [caret, setCaret] = useState(0);
  const [opened, setOpened] = useState<Set<string | number>>(() => new Set());
  const word = /(?:^|\s)([@#][^\s@#]*)$/.exec(text.slice(0, caret))?.[1] ?? "";
  const options = word && suggest ? suggest(word).slice(0, 6) : [];

  function pick(o: Suggestion) {
    const start = caret - word.length;
    const next = `${text.slice(0, start)}${o.insert} ${text.slice(caret)}`;
    setText(next);
    const at = start + o.insert.length + 1;
    setCaret(at);
    pendingCaret.current = at;
  }
  // After picking a suggestion, the cursor goes after it in the same paint as the new text
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = pendingCaret.current;
    if (at === null || !box.current) return;
    pendingCaret.current = null;
    box.current.focus();
    box.current.setSelectionRange(at, at);
  }, [text]);
  const lastMine = [...msgs].reverse().find((m) => m.from === me && !m.pending)?.id;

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
      <div ref={list} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 flex flex-col gap-1.5 bg-cream" aria-live="polite">
        {msgs.length === 0 && empty}
        {msgs.map((m, i) => {
          const mine = m.from === me;
          const newDay = i === 0 || dayOf(msgs[i - 1].at) !== dayOf(m.at);
          const wasSeen = !m.pending && m.id <= otherRead;
          return (
            <div key={m.cid ?? m.id} className="flex flex-col">
              {newDay && <span className="self-center my-2 px-3 py-0.5 rounded-full bg-white border border-line text-[12px] font-semibold text-muted">{dayLabel(m.at)}</span>}
              <div className={`max-w-[82%] px-3 py-2 rounded-2xl text-[15px] leading-snug whitespace-pre-wrap break-words shadow-[0_1px_1px_rgba(0,0,0,.06)] ${mine ? "self-end bg-navy text-white rounded-br-md" : "self-start bg-white text-ink border border-line rounded-bl-md"}`}>
                {/* Names only in group chats, on the first of a run; a one-to-one chat already says who it is at the top */}
                {names && !mine && m.name && (i === 0 || msgs[i - 1].from !== m.from || newDay) && (
                  <span className={`block text-[12px] font-bold ${NAME_TONES[[...m.from].reduce((n, c) => n + c.charCodeAt(0), 0) % NAME_TONES.length]}`}>{m.name}</span>
                )}
                {isLong(m.text) && !opened.has(m.cid ?? m.id) ? (
                  <>
                    <span className="block overflow-hidden" style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: LONG_LINES }}>
                      {renderText ? renderText(m.text, mine, m.id) : m.text}
                    </span>
                    <button type="button" onClick={() => setOpened((prev) => new Set(prev).add(m.cid ?? m.id))} className={`mt-1 text-[14px] font-bold cursor-pointer ${mine ? "text-[#7FB2FF]" : "text-accent"}`}>
                      Show more
                    </button>
                  </>
                ) : renderText ? (
                  renderText(m.text, mine, m.id)
                ) : (
                  m.text
                )}
                <span className={`float-right ml-2 mt-1 -mb-0.5 inline-flex items-center gap-0.5 text-[11px] ${mine ? "text-navy-text" : "text-muted"}`}>
                  {timeOf(m.at)}
                  {mine &&
                    (m.pending ? (
                      <Clock className="w-3.5 h-3.5" aria-label="Sending" />
                    ) : wasSeen ? (
                      <CheckCheck className="w-4 h-4 text-[#7FB2FF]" aria-label="Seen" />
                    ) : (
                      <Check className="w-4 h-4" aria-label="Sent" />
                    ))}
                </span>
              </div>
              {seen && mine && m.id === lastMine && <span className="self-end mt-0.5 text-[12px] text-muted">{seen}</span>}
            </div>
          );
        })}
        {typing && <span className="self-start mt-1 px-3 py-1.5 rounded-2xl bg-white border border-line text-[13px] text-muted italic">{typingName} is typing…</span>}
      </div>
      {options.length > 0 && (
        <ul role="listbox" aria-label="Suggestions" className="border-t border-line bg-white max-h-56 overflow-y-auto">
          {options.map((o) => (
            <li key={o.key}>
              <button type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} className="w-full text-left px-4 py-2.5 text-[15px] hover:bg-cream cursor-pointer">
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        // The space for the phone's home bar is only needed while the keyboard is closed (typing = it's open)
        className={`shrink-0 flex items-end gap-2 px-2.5 pt-2 border-t border-line bg-white ${safeBottom ? "pb-[max(8px,env(safe-area-inset-bottom))] focus-within:pb-2" : "pb-2"}`}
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
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            if (Date.now() - lastTyped.current > 3000) {
              lastTyped.current = Date.now();
              onTyping();
            }
          }}
          enterKeyHint={touch() ? "enter" : "send"}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch()) {
              e.preventDefault();
              if (options.length) pick(options[0]);
              else send();
            }
          }}
          className="flex-1 resize-none rounded-[20px] border border-line bg-page px-3.5 py-[7px] text-[16px] leading-snug max-h-[124px] focus:outline-none focus:border-navy"
        />
        <button type="submit" aria-label="Send" disabled={!text.trim() || disabled} className="shrink-0 w-[38px] h-[38px] rounded-full bg-accent hover:bg-accent-800 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer">
          <SendHorizontal className="w-[18px] h-[18px]" />
        </button>
      </form>
    </div>
  );
}
