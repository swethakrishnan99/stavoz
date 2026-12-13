import { isEmbedded } from "../lib/embedded";
import { usePlan } from "../state/planContext";
import { LayoutGrid, Package, ArrowLeftRight, MapPin, BarChart3, Settings, LogIn, LogOut, ShoppingBag, Sparkles, Truck, MonitorDown, MessagesSquare } from "lucide-react";
import { useInstallPrompt } from "../lib/useInstallPrompt";
import { useNavigate } from "react-router";
import { useTeamChat } from "../state/teamChatContext";
import { useNewTeamMessages, useTeamMessages } from "../lib/teamMessages";
import type { LucideIcon } from "lucide-react";
import type { Navigate, Screen } from "../types";
import { useInventory } from "../state/inventoryContext";
import LogoMark, { Wordmark } from "./Logo";
import { useAuth } from "../state/authContext";
import { useSignOut } from "../lib/useSignOut";

const NAV_ITEMS: { key: Screen; label: string; icon: LucideIcon; also?: Screen[] }[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { key: "products", label: "Products", icon: Package, also: ["product"] },
  { key: "sales", label: "Orders", icon: ShoppingBag },
  { key: "deliveries", label: "Deliveries", icon: Truck },
  { key: "movements", label: "Stock movements", icon: ArrowLeftRight },
  { key: "messages", label: "Messages", icon: MessagesSquare },
  { key: "locations", label: "Locations", icon: MapPin },
  { key: "reports", label: "Reports", icon: BarChart3 },
  { key: "assistant", label: "Ask Stavoz", icon: Sparkles },
  { key: "settings", label: "Settings", icon: Settings },
];

export default function Sidebar({ active, onNavigate, businessName }: { active: Screen; onNavigate: Navigate; businessName: string }) {
  const { can, currentUser, products, cloud } = useInventory();
  const auth = useAuth();
  const { signOut, dialog: signOutDialog } = useSignOut();
  const plan = usePlan();
  const routerNavigate = useNavigate();
  const chat = useTeamChat();
  const unread = chat?.unread ?? 0;
  const teamMessages = useTeamMessages();
  const fresh = useNewTeamMessages(chat);
  const { how, install } = useInstallPrompt();
  const accountButton = "mt-3 -mx-3 flex items-center gap-3 min-h-11 px-3 rounded-[10px] text-[15px] text-navy-text hover:bg-navy-700/60 hover:text-white cursor-pointer";
  return (
    <aside id="app-sidebar" className="hidden md:flex w-[220px] shrink-0 bg-navy text-white flex-col gap-1 px-4 py-6 sticky top-0 h-screen self-start">
      <button type="button" onClick={() => routerNavigate("/")} aria-label="Stavoz home page" className="flex items-center gap-2.5 px-2 pb-6 cursor-pointer text-left">
        <LogoMark className="w-11 h-11" />
        <Wordmark />
      </button>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {NAV_ITEMS.filter((t) => (t.key !== "reports" || can("viewReports")) && (t.key !== "messages" || teamMessages.on)).map(({ key, label, icon: Icon, also = [] }) => {
          const isActive = [key, ...also].includes(active);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onNavigate(key)}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-3 min-h-11 px-3 rounded-[10px] text-[15px] text-left cursor-pointer transition-colors ${
                isActive ? "bg-white/10 text-white font-semibold" : "text-navy-text hover:bg-cream/[.06] hover:text-white"
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              {label}
              {key === "messages" && fresh && !unread && <span className="ml-auto px-2 py-0.5 rounded-full bg-accent text-white text-[12px] font-bold">New</span>}
              {key === "messages" && unread > 0 && <span className="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-white text-[12px] font-bold flex items-center justify-center">{unread}</span>}
            </button>
          );
        })}
      </nav>

      {how === "prompt" && !isEmbedded() && (
        <button type="button" onClick={() => void install()} className="mt-auto mb-3 flex items-center gap-3 min-h-11 px-3 rounded-[10px] text-[15px] font-semibold text-white bg-white/10 hover:bg-white/15 cursor-pointer">
          <MonitorDown className="w-[18px] h-[18px]" aria-hidden="true" />
          Install app
        </button>
      )}
      <div className={`${how === "prompt" && !isEmbedded() ? "" : "mt-auto "}pt-4 px-3 border-t border-navy-line text-[13px] text-navy-text leading-normal`}>
        <div className="text-white font-semibold">{businessName}</div>
        <div>
          {plan.pro ? (plan.status?.status === "trialing" ? "Pro trial" : "Pro plan") : "Free plan"} · {plan.pro ? `${products.length} items` : `${products.length} of ${plan.limits.products} items`}
        </div>
        {currentUser && (
          <button type="button" onClick={() => routerNavigate("/settings/account")} className="mt-2 text-left hover:text-white cursor-pointer">
            {cloud.linked ? "Signed in as" : "Using as"} <span className="font-semibold text-white">{currentUser.name}</span> · {currentUser.role}
          </button>
        )}
        {cloud.linked && (
          <div className="mt-1 flex items-center gap-1.5" role="status">
            <span className={`w-2 h-2 rounded-full ${cloud.status === "synced" ? "bg-[#6FD3A0]" : cloud.status === "syncing" ? "bg-coral-light" : "bg-warning"}`} aria-hidden="true" />
            {cloud.status === "synced" ? "Synced" : cloud.status === "syncing" ? "Syncing…" : cloud.status === "offline" ? "Offline · will sync" : "Not synced"}
          </div>
        )}
        {auth.status === "signedIn" && !isEmbedded() && (
          <button type="button" onClick={() => void signOut()} className={accountButton}>
            <LogOut className="w-[18px] h-[18px]" aria-hidden="true" />
            Sign out
          </button>
        )}
        {auth.status === "signedOut" && (
          <button type="button" onClick={() => routerNavigate("/login")} className={accountButton}>
            <LogIn className="w-[18px] h-[18px]" aria-hidden="true" />
            Sign in
          </button>
        )}
      </div>
      {signOutDialog}
    </aside>
  );
}
