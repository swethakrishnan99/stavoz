import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import PageHeader from "./PageHeader";
import { buildContext, paragraphs } from "../lib/assistant";
import { askAssistant, type AssistantTurn } from "../lib/assistantApi";
import { todayISO } from "../lib/dates";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";

const SUGGESTIONS = [
  "What should I reorder this week?",
  "What sold the most in the last 30 days?",
  "Which items haven't moved lately?",
  "What's on order and when does it arrive?",
];

function Answer({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2">
      {paragraphs(text).map((p, i) =>
        p.list ? (
          <ul key={i} className="list-disc pl-5 flex flex-col gap-1">
            {p.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{p.text}</p>
        ),
      )}
    </div>
  );
}

/** Ask Stavoz: questions about your stock, answered from what's in the app. It reads; it never changes anything. */
export default function Assistant() {
  const inventory = useInventory();
  const auth = useAuth();
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState<{ remaining: number; limit: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // Braces matter: newer browsers return a promise from scrollIntoView, and an effect may only return a clean-up function
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end", behavior: "smooth" });
  }, [turns, asking]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || asking) return;
    setError("");
    setAsking(true);
    setQuestion("");
    const history = turns;
    setTurns([...history, { role: "user", text: q }]);
    const context = buildContext(inventory, todayISO());
    const businessId = inventory.cloud.linked ? inventory.cloud.businessId : null;
    const token = businessId ? await auth.accessToken() : null;
    const reply = await askAssistant({ question: q, context, history, businessId }, token);
    if (reply.remaining !== undefined && reply.limit !== undefined) setLeft({ remaining: reply.remaining, limit: reply.limit });
    if (reply.answer) setTurns((t) => [...t, { role: "assistant", text: reply.answer! }]);
    else {
      setError(reply.error ?? "Something went wrong. Try again.");
      setTurns(history);
      setQuestion(q);
    }
    setAsking(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12 max-w-[860px]">
      <PageHeader title="Ask Stavoz" subtitle="Questions about your stock, answered from what's in Stavoz." />

      {turns.length === 0 && (
        <section aria-label="Try asking" className="bg-card border border-line rounded-[18px] p-6 flex flex-col gap-4">
          <p className="flex items-center gap-2 font-semibold">
            <Sparkles className="w-5 h-5 text-accent" aria-hidden="true" />
            Try asking
          </p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                disabled={asking}
                className="min-h-11 px-4 py-2 rounded-full border border-line bg-cream text-sm text-left hover:bg-line-soft cursor-pointer disabled:opacity-60"
              >
                {s}
              </button>
            ))}
          </div>
        </section>
      )}

      {turns.length > 0 && (
        <section aria-label="Conversation" aria-live="polite" className="flex flex-col gap-4">
          {turns.map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="self-end max-w-[85%] bg-navy text-white rounded-[18px] rounded-br-md px-4 py-3 text-[15px]">
                {t.text}
              </p>
            ) : (
              <div key={i} className="self-start max-w-[92%] bg-card border border-line rounded-[18px] rounded-bl-md px-4 py-3 text-[15px]">
                <Answer text={t.text} />
              </div>
            ),
          )}
          {asking && (
            <p className="self-start text-sm text-muted" role="status">
              Looking at your stock…
            </p>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="assistant-question" className="sr-only">
          Your question
        </label>
        <div className="flex gap-2">
          <input
            id="assistant-question"
            type="text"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about your stock, sales or suppliers"
            className="flex-1 min-w-0 h-12 px-4 rounded-[12px] border border-input bg-white text-[15px] outline-none focus:border-ink"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            aria-label="Ask"
            className="w-12 h-12 shrink-0 grid place-items-center rounded-[12px] bg-navy text-white cursor-pointer disabled:opacity-50"
          >
            <ArrowUp className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-muted">
          {left ? `${left.remaining} of ${left.limit} questions left today. ` : ""}
          Answers come from AI and can be wrong, so check before you order. It can read your stock but never changes anything.
        </p>
      </form>
      <div ref={end} />
    </main>
  );
}
