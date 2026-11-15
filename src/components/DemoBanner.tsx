import { useStartSetup } from "../lib/useStartSetup";

/** A reminder that this is sample data, with a quick way to start for real. */
export default function DemoBanner() {
  const startSetup = useStartSetup();
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-5 py-2 bg-navy-700 text-white text-sm text-center">
      <span>You're looking at a demo bakery with sample data.</span>
      <button type="button" onClick={startSetup} className="font-semibold text-coral-light underline underline-offset-2 cursor-pointer">
        Set up my business
      </button>
    </div>
  );
}
