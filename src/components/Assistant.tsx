import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import PageHeader from "./PageHeader";
import { buildContext, paragraphs } from "../lib/assistant";
import { askAssistant, type AssistantTurn } from "../lib/assistantApi";
import { draftFacts, draftOrders, forecastFacts, forecastNeeds, HISTORY_WEEKS, parseAction, type AgentAction, type Draft, type NeedRow } from "../lib/agent";
import { DraftList, ForecastCard, Steps } from "./AgentCards";
import { usePlan } from "../state/planContext";
import { todayISO } from "../lib/dates";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";

const SUGGESTIONS = [
  "Create purchase orders for low-stock items",
  "How much stock do I need for the next 3 weeks?",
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

/** An answer, with what the agent did and found (a forecast or purchase order drafts) */
type Turn = AssistantTurn & { steps?: string[]; forecast?: { days: number; rows: NeedRow[] }; drafts?: Draft[] };

/**
 * Ask Stavoz: questions about your stock, answered from what's in the app. As an agent it can also work out a
 * forecast or draft purchase orders: the model picks the tool, the app runs it on its own data (lib/agent), and
 * the model explains the result. It never changes anything by itself: a draft waits for the owner to tap Create.
 */
export default function Assistant() {
  const inventory = useInventory();
  const auth = useAuth();
  const { pro } = usePlan();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [working, setWorking] = useState<string[] | null>(null);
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
    const past = history.map(({ role, text }) => ({ role, text }));
    const reply = await askAssistant({ question: q, context, history: past, businessId, tools: true }, token);
    if (reply.remaining !== undefined && reply.limit !== undefined) setLeft({ remaining: reply.remaining, limit: reply.limit });
    const action = reply.answer ? parseAction(reply.answer) : null;
    if (action) {
      // The model asked for a tool: run it here, then ask it to explain what was found
      const done = run(action);
      setWorking(done.steps);
      const explained = done.facts && reply.step ? await askAssistant({ question: q, context, history: past, businessId, observation: done.facts, step: reply.step }, token) : {};
      const text = explained.answer && !parseAction(explained.answer) ? explained.answer : done.fallback;
      setTurns((t) => [...t, { role: "assistant", text, steps: done.steps, ...done.card }]);
      setWorking(null);
    } else if (reply.answer) setTurns((t) => [...t, { role: "assistant", text: reply.answer! }]);
    else {
      setError(reply.error ?? "Something went wrong. Try again.");
      setTurns(history);
      setQuestion(q);
    }
    setAsking(false);
  };

  /** Runs a tool the model picked, on the app's own data */
  function run(action: AgentAction): { steps: string[]; facts: string; fallback: string; card: Pick<Turn, "forecast" | "drafts"> } {
    const today = todayISO();
    if (action.tool === "forecast") {
      if (!pro) return { steps: [], facts: "", fallback: "Forecasts for the weeks ahead come with Pro.", card: {} };
      const rows = forecastNeeds(inventory, today, action.days);
      const order = rows.filter((r) => r.order > 0 && !r.made).length;
      return {
        steps: [`Read ${HISTORY_WEEKS} weeks of stock movements`, `Worked out sales speed and trend for ${rows.length} items`, "Took off stock on hand and already on order"],
        facts: forecastFacts(rows, action.days, today),
        fallback: order ? `${order} ${order === 1 ? "item needs" : "items need"} ordering to last the next ${action.days} days.` : `What you have lasts the next ${action.days} days.`,
        card: { forecast: { days: action.days, rows } },
      };
    }
    const rows = action.days && pro ? forecastNeeds(inventory, today, action.days) : [];
    const drafts = draftOrders(inventory, today, rows);
    const items = drafts.reduce((n, d) => n + d.lines.length, 0);
    return {
      steps: [
        `Checked stock for ${inventory.products.filter((p) => !p.bundle).length} items`,
        `Found ${items} ${action.days ? `low or needed in the next ${action.days} days` : "low or out of stock"}`,
        "Grouped by supplier and worked out quantities",
      ],
      facts: draftFacts(drafts),
      fallback: items ? `Here are the drafts. Nothing is created until you tap Create.` : "Nothing is low right now, so there's nothing to order.",
      card: { drafts },
    };
  }

  /** The period on a forecast changed: worked out again here, no new question */
  const reforecast = (i: number, days: number) =>
    setTurns((t) => t.map((turn, j) => (j === i && turn.forecast ? { ...turn, forecast: { days, rows: forecastNeeds(inventory, todayISO(), days) } } : turn)));

  /** "Draft POs for these" under a forecast */
  const draftFrom = (rows: NeedRow[], days: number) => {
    const drafts = draftOrders(inventory, todayISO(), rows);
    const items = drafts.reduce((n, d) => n + d.lines.length, 0);
    setTurns((t) => [
      ...t,
      { role: "user", text: `Draft purchase orders for the next ${days} days` },
      {
        role: "assistant",
        text: items ? "Here are the drafts. Nothing is created until you tap Create." : "Everything needed is already on order.",
        steps: [`Took the ${items} items to order from the forecast, and anything low`, "Grouped by supplier"],
        drafts,
      },
    ]);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12 max-w-[860px]">
      <PageHeader title="Ask Stavoz" subtitle="Ask about your stock, forecast what you'll need, and draft purchase orders." />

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
              <div key={i} className={`self-start ${t.forecast || t.drafts ? "w-full max-w-[560px]" : "max-w-[92%]"} bg-card border border-line rounded-[18px] rounded-bl-md px-4 py-3 text-[15px]`}>
                {t.steps && t.steps.length > 0 && <Steps steps={t.steps} />}
                <Answer text={t.text} />
                {t.forecast && <ForecastCard days={t.forecast.days} rows={t.forecast.rows} onDays={(d) => reforecast(i, d)} onDraft={() => draftFrom(t.forecast!.rows, t.forecast!.days)} />}
                {t.drafts && <DraftList drafts={t.drafts} />}
              </div>
            ),
          )}
          {asking && (
            <div className="self-start text-sm text-muted" role="status">
              {working ? (
                <>
                  <Steps steps={working} />
                  Explaining what it found…
                </>
              ) : (
                "Looking at your stock…"
              )}
            </div>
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
          Answers come from AI and can be wrong, so check before you order. Forecasts and order amounts are worked out by Stavoz, and nothing is ordered until you tap Create.
        </p>
      </form>
      <div ref={end} />
    </main>
  );
}
