import { useState } from "react";
import { useNavigate } from "react-router";
import { Home, Package, ScanLine, BarChart3, MoreHorizontal, ArrowLeftRight, MapPin, Settings, ChevronRight, LogIn, LogOut, ShoppingBag, Sparkles, Truck, MessagesSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Navigate, Screen } from "../types";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { useSignOut } from "../lib/useSignOut";
import Modal from "./Modal";
import { useTeamChat } from "../state/teamChatContext";

// Phone tab bar (the installable web app). "More" holds the rest of the computer sidebar.
const TABS: { key: Screen; label: string; icon: LucideIcon; also?: Screen[] }[] = [
  { key: "dashboard", label: "Home", icon: Home },
  { key: "products", label: "Products", icon: Package, also: ["product"] },
  { key: "scan", label: "Scan", icon: ScanLine },
  { key: "reports", label: "Reports", icon: BarChart3 },
];

const MORE: { key: Screen; label: string; hint: string; icon: LucideIcon }[] = [
  { key: "messages", label: "Messages", hint: "Chat with your team", icon: MessagesSquare },
  { key: "assistant", label: "Ask Stavoz", hint: "Questions about your stock, answered by AI", icon: Sparkles },
  { key: "sales", label: "Orders", hint: "Customer orders to pack and ship", icon: ShoppingBag },
  { key: "deliveries", label: "Deliveries", hint: "Supplier orders on their way to you", icon: Truck },
  { key: "movements", label: "Stock movements", hint: "Every stock in, stock out and count", icon: ArrowLeftRight },
  { key: "locations", label: "Locations", hint: "Where your stock is kept", icon: MapPin },
  { key: "settings", label: "Settings", hint: "Business, team and sync", icon: Settings },
];

export default function BottomNav({ active, onNavigate }: { active: Screen; onNavigate: Navigate }) {
  const { can, currentUser, business } = useInventory();
  const auth = useAuth();
  const { signOut, dialog: signOutDialog } = useSignOut();
  const routerNavigate = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = useTeamChat()?.unread ?? 0;
  const tabs = TABS.filter((t) => t.key !== "reports" || can("viewReports"));
  const moreActive = MORE.some((m) => m.key === active);
  const tabClass = (on: boolean) =>
    `flex flex-col items-center justify-center gap-1 min-h-13 text-xs cursor-pointer ${on ? "text-accent font-bold" : "text-muted font-semibold"}`;

  function go(key: Screen) {
    setOpen(false);
    onNavigate(key);
  }

  return (
    <>
      <nav
        aria-label="App"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line grid px-2 pt-1.5 pb-[max(22px,env(safe-area-inset-bottom))]"
      >
        {tabs.map(({ key, label, icon: Icon, also = [] }) => {
          const isActive = [key, ...also].includes(active);
          return (
            <button key={key} type="button" onClick={() => onNavigate(key)} aria-current={isActive ? "page" : undefined} className={tabClass(isActive)}>
              <Icon className="w-[22px] h-[22px]" />
              {label}
            </button>
          );
        })}
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-current={moreActive ? "page" : undefined} className={tabClass(moreActive || open)}>
          <span className="relative">
            <MoreHorizontal className="w-[22px] h-[22px]" />
            {unread > 0 && <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[11px] font-bold flex items-center justify-center" aria-label={`${unread} unread messages`}>{unread}</span>}
          </span>
          More
        </button>
      </nav>

      {open && (
        <Modal title="More" onClose={() => setOpen(false)} maxWidth="sm:max-w-md">
          <div className="flex flex-col px-5 pt-1 pb-[max(16px,env(safe-area-inset-bottom))]">
            {MORE.map(({ key, label, hint, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => go(key)}
                aria-current={active === key ? "page" : undefined}
                className="flex items-center gap-3.5 py-3.5 border-t border-line-soft first:border-t-0 text-left cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-cream flex items-center justify-center text-navy-700">
                  <Icon className="w-5 h-5" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-[16px]">{label}</span>
                  <span className="block text-[13px] text-muted">{hint}</span>
                </span>
                {key === "messages" && unread > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-accent text-white text-[12px] font-bold flex items-center justify-center">{unread}</span>}
                <ChevronRight className="w-5 h-5 text-muted" aria-hidden="true" />
              </button>
            ))}
            <div className="flex items-center gap-3 pt-3.5 mt-1 border-t border-line-soft">
              <span className="flex-1 min-w-0 text-[13px] text-muted">
                {business.name}
                {currentUser ? ` · ${currentUser.name}, ${currentUser.role}` : ""}
              </span>
              {auth.status === "signedIn" && (
                <button type="button" onClick={() => void signOut()} className="flex items-center gap-1.5 min-h-11 text-[15px] font-semibold text-accent cursor-pointer">
                  <LogOut className="w-[18px] h-[18px]" />
                  Sign out
                </button>
              )}
              {auth.status === "signedOut" && (
                <button type="button" onClick={() => routerNavigate("/login")} className="flex items-center gap-1.5 min-h-11 text-[15px] font-semibold text-accent cursor-pointer">
                  <LogIn className="w-[18px] h-[18px]" />
                  Sign in
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {signOutDialog}
    </>
  );
}
