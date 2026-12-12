import { useState, type FormEvent } from "react";
import { ArrowLeft, MessageCircle, Plus, User, Users, X } from "lucide-react";
import Button from "./Button";
import { TEMPLATES, templateFor } from "../lib/templates";
import type { NewBusiness } from "../state/InventoryProvider";

const inputClass =
  "h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";

interface SetupBusinessProps {
  /** then: "invite" when they chose a team and want to invite people now */
  onStart: (business: NewBusiness, then?: "invite") => void;
  onCancel?: () => void;
  submitLabel?: string;
}

/** The few questions needed to start a business of your own. Everything can be changed later. */
export default function SetupBusiness({ onStart, onCancel, submitLabel = "Start using Stavoz" }: SetupBusinessProps) {
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [locations, setLocations] = useState(TEMPLATES[0].locations.map((l) => l.name));
  const [newLocation, setNewLocation] = useState("");
  const [error, setError] = useState("");
  // Step 2: who'll use Stavoz (sets up Team Messages)
  const [step, setStep] = useState<1 | 2>(1);
  const [who, setWho] = useState<"solo" | "team" | null>(null);

  function pickTemplate(id: string) {
    setTemplateId(id);
    setLocations(templateFor(id).locations.map((l) => l.name));
  }

  function addLocation() {
    const name = newLocation.trim();
    if (!name) return;
    if (!locations.some((l) => l.toLowerCase() === name.toLowerCase())) setLocations((list) => [...list, name]);
    setNewLocation("");
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!businessName.trim()) return setError("Enter your business name.");
    const all = newLocation.trim() ? [...locations, newLocation.trim()] : locations;
    if (!all.length) return setError("Add at least one place where you keep stock.");
    setLocations(all);
    setNewLocation("");
    setStep(2);
  }

  const start = (then?: "invite") => onStart({ businessName, ownerName, ownerEmail, templateId, locations, withTeam: who === "team" }, then);

  if (step === 2) return <WhoUsesIt who={who} onPick={setWho} onBack={() => setStep(1)} onStart={start} submitLabel={submitLabel} />;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <label className="flex flex-col gap-2 text-sm font-semibold">
        Business name
        <input
          type="text"
          value={businessName}
          onChange={(e) => {
            setBusinessName(e.target.value);
            setError("");
          }}
          placeholder="e.g. Rosie's Cakes"
          className={inputClass}
          autoComplete="organization"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Your name <span className="font-normal text-muted -mt-1.5 text-[13px]">(optional)</span>
          <input type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} className={inputClass} autoComplete="name" />
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Your email <span className="font-normal text-muted -mt-1.5 text-[13px]">(optional)</span>
          <input type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} className={inputClass} autoComplete="email" />
        </label>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold mb-2">What kind of business is it?</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {TEMPLATES.map((t) => (
            <label
              key={t.id}
              className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${templateId === t.id ? "border-ink bg-table-head" : "border-input hover:bg-line-soft"}`}
            >
              <input type="radio" name="template" checked={templateId === t.id} onChange={() => pickTemplate(t.id)} className="mt-1 accent-navy" />
              <span>
                <span className="block text-sm font-semibold">{t.label}</span>
                <span className="block text-[13px] text-muted">{t.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="text-[13px] text-muted">
          Starts you with the categories {templateFor(templateId).categories.join(", ")}. You can rename or add more in Settings.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold mb-2">Where do you keep stock?</legend>
        <ul className="flex flex-wrap gap-2">
          {locations.map((l) => (
            <li key={l} className="flex items-center gap-1 h-9 pl-3 pr-1 rounded-full border border-input bg-white text-sm">
              {l}
              <button
                type="button"
                onClick={() => setLocations((list) => list.filter((x) => x !== l))}
                aria-label={`Remove ${l}`}
                className="w-7 h-7 rounded-full flex items-center justify-center text-muted hover:bg-line-soft hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <label className="flex-1">
            <span className="sr-only">Another location</span>
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLocation();
                }
              }}
              placeholder="Add another, e.g. Garage"
              className={inputClass}
            />
          </label>
          <Button type="button" onClick={addLocation}>
            <Plus className="w-[18px] h-[18px]" />
            Add
          </Button>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        {onCancel && (
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary">
          Next
        </Button>
      </div>
    </form>
  );
}

/** Step 2 of setup: just me, or me and my team. A team gets Team Messages (free); a one-person shop keeps a simpler menu. */
function WhoUsesIt({ who, onPick, onBack, onStart, submitLabel }: { who: "solo" | "team" | null; onPick: (who: "solo" | "team") => void; onBack: () => void; onStart: (then?: "invite") => void; submitLabel: string }) {
  const choice = (key: "solo" | "team", Icon: typeof User, title: string, hint: string) => (
    <button
      type="button"
      aria-pressed={who === key}
      onClick={() => onPick(key)}
      className={`flex flex-col items-start gap-1.5 p-3.5 rounded-[14px] border-2 text-left cursor-pointer bg-white ${who === key ? "border-ink shadow-[0_2px_8px_rgba(15,30,61,.10)]" : "border-line hover:border-input"}`}
    >
      <Icon className="w-6 h-6 text-navy-700" aria-hidden="true" />
      <span className="text-[16px] font-bold">{title}</span>
      <span className="text-[13px] text-muted leading-snug">{hint}</span>
    </button>
  );
  return (
    <div className="flex flex-col gap-5">
      <button type="button" onClick={onBack} className="self-start -mt-1 flex items-center gap-1.5 text-sm font-semibold text-navy-700 hover:underline cursor-pointer">
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back
      </button>
      <div>
        <h2 className="font-display text-[24px] font-bold leading-tight">Who'll use Stavoz?</h2>
        <p className="text-muted mt-1">This sets up your menu. You can change it anytime in Settings.</p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {choice("solo", User, "Just me", "I run the shop on my own")}
        {choice("team", Users, "Me and my team", "Staff help with stock or orders")}
      </div>

      {who === "team" && (
        <section aria-label="Team Messages" className="flex flex-col gap-3 rounded-2xl border border-line bg-cream p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[15px] font-bold">Team Messages</span>
            <span className="px-2.5 py-1 rounded-full bg-success-100 text-success text-[12px] font-bold">Free, no extra charge</span>
          </div>
          <div aria-hidden="true" className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-3">
            <span className="self-start rounded-md bg-[#E3E8F4] px-2 py-0.5 text-[12px] font-semibold text-navy-700">Order #1042 · Leah M.</span>
            <span className="self-start max-w-[85%] rounded-[14px] rounded-bl-[4px] bg-cream px-3 py-2 text-[14px] leading-snug">
              <span className="block text-[11px] font-bold text-success">Priya</span>
              <span className="font-semibold text-accent">@Sam</span> it's packed and on the shelf by the door
            </span>
            <span className="self-end max-w-[85%] rounded-[14px] rounded-br-[4px] bg-navy px-3 py-2 text-[14px] leading-snug text-white">Thanks! Marking it shipped now</span>
          </div>
          <p className="text-[14px] text-muted">Chat with your staff, and leave notes right on orders, deliveries and products.</p>
        </section>
      )}
      {who === "solo" && (
        <div className="flex gap-3 rounded-2xl border border-line bg-cream p-4 text-[14px] leading-relaxed">
          <MessageCircle className="w-[22px] h-[22px] shrink-0 text-navy-700" aria-hidden="true" />
          <p>
            Your menu stays simple, without team chat. <b>Got staff later?</b> Turn on Team Messages in Settings anytime. It's free.
          </p>
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        {who === "team" ? (
          <>
            <Button key="later" onClick={() => onStart()}>I'll invite them later</Button>
            <Button key="invite" variant="primary" onClick={() => onStart("invite")}>
              Invite your team
            </Button>
          </>
        ) : (
          <Button key="start" variant="primary" disabled={!who} onClick={() => onStart()}>
            {submitLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
