import { Sparkles } from "lucide-react";
import { useNavigate } from "react-router";
import { usePlan } from "../state/planContext";

/** Where a Pro feature is off: what it does, and the way to the plan page. Nothing when Pro is on. */
export default function ProNotice({ what, className = "" }: { what: string; className?: string }) {
  const { pro, status } = usePlan();
  const navigate = useNavigate();
  if (pro) return null;
  const trial = status?.canTrial !== false;
  return (
    <div className={`rounded-xl border border-line bg-cream/60 px-4 py-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}>
      <Sparkles className="w-4 h-4 text-accent-800 shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-[200px]">
        <strong>Pro:</strong> {what}
      </span>
      <button type="button" onClick={() => navigate("/settings/account#plan")} className="font-semibold text-accent hover:underline cursor-pointer">
        {trial ? "Try Pro free for 14 days" : "See Pro"}
      </button>
    </div>
  );
}
