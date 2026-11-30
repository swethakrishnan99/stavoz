import { RefreshCw } from "lucide-react";
import { useAppUpdate } from "../lib/appUpdate";

/** A new version of Stavoz is downloaded: one tap to switch, when it suits you. */
export default function UpdateBanner() {
  const apply = useAppUpdate();
  if (!apply) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-5 py-2.5 bg-navy text-white text-sm text-center">
      <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>A new version of Stavoz is ready. Your data stays as it is.</span>
      <button type="button" onClick={apply} className="font-semibold underline underline-offset-2 cursor-pointer">
        Refresh now
      </button>
    </div>
  );
}
