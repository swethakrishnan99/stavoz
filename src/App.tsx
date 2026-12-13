import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { HIGHLIGHT_MS } from "./lib/timing";
import { goToMainSite, isDemoSite } from "./lib/site";
import { Routes, Route, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import Sidebar from "./components/Sidebar";
import BottomNav from "./components/BottomNav";
import Pricing from "./components/Pricing";
import Help from "./components/Help";
import Privacy from "./components/Privacy";
import { hasShopifyLaunch } from "./lib/shopifyApi";
import Terms from "./components/Terms";
import Dashboard from "./components/Dashboard";
import Products from "./components/Products";
import ProductDetail from "./components/ProductDetail";
import ScanCount from "./components/ScanCount";
import StockMovements from "./components/StockMovements";
import Sales from "./components/Sales";
import Assistant from "./components/Assistant";
import Deliveries from "./components/Deliveries";
import Locations from "./components/Locations";
import Reports from "./components/Reports";
import Settings from "./components/Settings";
import AddProduct from "./components/AddProduct";
import ReorderDialog from "./components/ReorderDialog";
import ReceiveOrder from "./components/ReceiveOrder";
import Toast, { type ToastProps } from "./components/Toast";
import Welcome from "./components/Welcome";
import Landing from "./components/Landing";
import LoadingScreen from "./components/LoadingScreen";
import { useAuth } from "./state/authContext";
import PoPlaced from "./components/PoPlaced";
import OrderBySupplier from "./components/OrderBySupplier";
import DemoBanner from "./components/DemoBanner";
import SyncBanner from "./components/SyncBanner";
import UpdateBanner from "./components/UpdateBanner";
import SupportChat from "./components/SupportChat";
import Messages from "./components/Messages";
import { useTeamMessages } from "./lib/teamMessages";
import NotAllowed from "./components/NotAllowed";
import AuthGate from "./components/AuthGate";
import AuthPage from "./components/AuthPage";
import { isAuthPath } from "./lib/authPaths";
import { HOME_TITLE, windowTitle } from "./lib/windowTitle";
import { forgetSetupNext, pageAfterSetup, setupNextPending } from "./lib/setupNext";
import { reorderItem } from "./lib/inventory";
import { useInventory } from "./state/inventoryContext";
import { ALL_LOCATIONS } from "./lib/sampleData";
import type { NavFilter, Navigate as NavigateFn, Product, PurchaseOrder, ReorderItem, Screen } from "./types";

const PATHS: Partial<Record<Screen, string>> = {
  dashboard: "/dashboard",
  products: "/products",
  movements: "/movements",
  sales: "/orders",
  deliveries: "/deliveries",
  locations: "/locations",
  reports: "/reports",
  settings: "/settings",
  scan: "/scan",
  assistant: "/ask",
  messages: "/messages",
};

// Which nav item to highlight for the current address
function screenFor(pathname: string): Screen {
  if (pathname.startsWith("/products/")) return "product";
  const match = Object.entries(PATHS).find(([, path]) => path !== "/" && pathname.startsWith(path));
  return match ? (match[0] as Screen) : "dashboard";
}

interface ProductsRouteProps {
  newProductId: string | null;
  onAddProduct: () => void;
  onNavigate: NavigateFn;
  onReceive: (productId: string) => void;
  onDelete: (productId: string) => void;
  onDeleteMany: (productIds: string[]) => void;
}

function ProductsRoute({ newProductId, onAddProduct, onNavigate, onReceive, onDelete, onDeleteMany }: ProductsRouteProps) {
  const [params] = useSearchParams();
  return (
    <Products
      key={params.toString()} // a new filter from another screen starts the page fresh
      initialQuery={params.get("q") ?? ""}
      initialLocation={params.get("loc") ?? ALL_LOCATIONS}
      initialStatus={params.get("status") ?? "all"}
      newProductId={newProductId}
      onAddProduct={onAddProduct}
      onNavigate={onNavigate}
      onReceive={onReceive}
      onDelete={onDelete}
      onDeleteMany={onDeleteMany}
    />
  );
}

/** Orders; ?q=#1011 (from an alert) searches for that order and opens it */
function SalesPage() {
  const [params] = useSearchParams();
  return <Sales key={params.toString()} initialQuery={params.get("q") ?? ""} />;
}

type ProductRouteProps = Omit<ComponentProps<typeof ProductDetail>, "productId">;

function ProductRoute(props: ProductRouteProps) {
  const { id = "" } = useParams();
  return <ProductDetail key={id} productId={id} {...props} />;
}

function ScanRoute() {
  const [params] = useSearchParams();
  const { state } = useLocation() as { state: { from?: string } | null };
  const navigate = useNavigate();
  const id = params.get("id") ?? ""; // none until something is scanned or typed
  return (
    <ScanCount
      key={id}
      productId={id}
      onClose={() => navigate(state?.from ?? "/dashboard")}
      onSwitchProduct={(next: string) => navigate(`/scan?id=${encodeURIComponent(next)}`, { replace: true, state })}
    />
  );
}

export default function App() {
  const { mode, can, business, nextPo, addProduct, placeOrder, products, deleteProduct, restoreProduct, rawProduct, cloud } = useInventory();
  const teamMessages = useTeamMessages();
  const location = useLocation();
  const auth = useAuth();
  const routerNavigate = useNavigate();
  // A business of their own is open (set up, or opened from the cloud): no setup left to carry on to
  useEffect(() => {
    if (mode === "own") forgetSetupNext();
  }, [mode]);
  const [adding, setAdding] = useState(false); // Add product pop-up
  const [newProductId, setNewProductId] = useState<string | null>(null); // highlighted in Products after adding
  const [reordering, setReordering] = useState<ReorderItem | null>(null); // item shown in the Reorder pop-up
  const [receiving, setReceiving] = useState<string | null>(null); // product id whose order is being received
  const [toast, setToast] = useState<Omit<ToastProps, "onClose"> | null>(null);
  const [placedPo, setPlacedPo] = useState<number | null>(null); // "PO placed" pop-up: send it to the supplier
  const [orderingBySupplier, setOrderingBySupplier] = useState(false);
  const closeToast = useCallback(() => setToast(null), []);

  const screen = screenFor(location.pathname);

  // New page, start at the top
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // The tab and the installed app's title bar name the screen; outside the app, the home page's title
  const inApp = mode !== null && location.pathname !== "/" && location.pathname !== "/start" && !isAuthPath(location.pathname);
  const productName = screen === "product" ? products.find((p) => p.id === decodeURIComponent(location.pathname.slice("/products/".length)))?.name : undefined;
  useEffect(() => {
    document.title = inApp ? windowTitle(screen, productName) : HOME_TITLE;
  }, [inApp, screen, productName]);

  /** Screens call onNavigate("products", { status: "low" }) etc.; this turns it into an address. */
  const navigate: NavigateFn = (next: Screen, filter: NavFilter = {}) => {
    setNewProductId(null);
    if (next === "product") return routerNavigate(`/products/${encodeURIComponent(filter.id ?? "")}`);
    if (next === "scan") {
      const query = filter.id ? `?id=${encodeURIComponent(filter.id)}` : "";
      return routerNavigate(`/scan${query}`, { state: { from: location.pathname + location.search } });
    }
    const params = new URLSearchParams();
    if (filter.query) params.set("q", filter.query);
    if (filter.loc && filter.loc !== ALL_LOCATIONS) params.set("loc", filter.loc);
    if (filter.status && filter.status !== "all") params.set("status", filter.status);
    const query = params.toString();
    routerNavigate(`${PATHS[next] ?? "/"}${query ? `?${query}` : ""}`);
  };

  function handleAdd(product: Product) {
    addProduct(product);
    setAdding(false);
    navigate("products");
    setNewProductId(product.id);
    setToast({ message: `Added ${product.name} (${product.id})` });
  }

  // The new product's row is lit up long enough to spot it, then goes back to normal
  useEffect(() => {
    if (!newProductId) return;
    const t = setTimeout(() => setNewProductId(null), HIGHLIGHT_MS);
    return () => clearTimeout(t);
  }, [newProductId]);

  function handleOrder(order: PurchaseOrder) {
    placeOrder(order);
    setReordering(null);
    setPlacedPo(order.po);
  }

  // Reorder from a product page uses the same pop-up as the dashboard
  function reorderProduct(id: string) {
    const product = products.find((p) => p.id === id);
    if (product) setReordering(reorderItem(product));
  }

  function handleDeleteMany(ids: string[]) {
    const snapshots = ids.map((id) => rawProduct(id)).filter((p): p is NonNullable<typeof p> => !!p);
    if (!snapshots.length) return;
    for (const p of snapshots) deleteProduct(p.id);
    const n = snapshots.length;
    setToast({
      message: `Deleted ${n} ${n === 1 ? "product" : "products"}.`,
      action: "Undo",
      onAction: () => {
        for (const p of snapshots) restoreProduct(p);
        setToast({ message: `${n} ${n === 1 ? "product is" : "products are"} back.` });
      },
    });
  }

  function handleDelete(id: string) {
    const snapshot = rawProduct(id);
    if (!snapshot) return;
    deleteProduct(id);
    navigate("products");
    setToast({
      message: `Deleted ${snapshot.name}.`,
      action: "Undo",
      onAction: () => {
        restoreProduct(snapshot);
        setToast({ message: `${snapshot.name} is back.` });
      },
    });
  }

  // Public pages, the same for everyone
  if (location.pathname === "/pricing") return <Pricing />;
  if (location.pathname === "/help") return <Help />;
  if (location.pathname === "/privacy") return <Privacy />;
  if (location.pathname === "/terms") return <Terms />;

  // demo.stavoz.app: only the demo. Sign-in and setup are on stavoz.app; the home page is the dashboard.
  if (isDemoSite()) {
    if (isAuthPath(location.pathname) || location.pathname === "/start") return <LeaveForMainSite path={location.pathname === "/start" ? "/signup" : location.pathname} />;
    if (mode !== "demo") return null; // loading the bakery
    if (location.pathname === "/") return <Navigate to="/dashboard" replace />;
  }

  // Signed up from "Set up my business" (maybe confirming the email in another tab): carry on to setup
  if (auth.status === "signedIn" && mode === null && setupNextPending() && !cloud.loading && location.pathname !== "/start" && !isAuthPath(location.pathname))
    return <Navigate to="/start" replace />;
  // Signed in and the business is on its way: the logo, not the demo or old data. The same while the saved
  // sign-in is being checked on a device with a business of its own, so the home page doesn't flash first.
  if ((cloud.loading || (auth.status === "loading" && mode === "own")) && !isAuthPath(location.pathname) && location.pathname !== "/start")
    return (
      <>
        <LoadingScreen />
        <AuthGate />
      </>
    );
  if (isAuthPath(location.pathname))
    return (
      <>
        <AuthPage />
        <AuthGate />
      </>
    );
  const signedIn = auth.status === "signedIn";
  // Opened from Shopify while signed out: sign in first, then Settings finishes connecting the store
  if (location.pathname.startsWith("/settings") && auth.status === "signedOut" && hasShopifyLaunch()) return <Navigate to="/login" replace />;
  // Setting up a business (from the home page or the demo)
  if (location.pathname === "/start" && mode !== "own")
    return (
      <>
        <Welcome key="setup" startWithSetup />
        <AuthGate />
      </>
    );
  // The home page: always for visitors. Signed in, go to the app (or pick a business if none is open here).
  if (location.pathname === "/" && signedIn && mode !== null) return <Navigate to="/dashboard" replace />;
  if (location.pathname === "/" || mode === null)
    return (
      <>
        {mode === null && signedIn ? <Welcome /> : <Landing />}
        <AuthGate />
      </>
    );
  if (screen === "scan")
    return (
      <>
        <ScanRoute />
        <AuthGate />
      </>
    );

  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar active={screen} onNavigate={navigate} businessName={business.name} />
      <div className="flex-1 min-w-0 flex flex-col">
      {mode === "demo" && <DemoBanner />}
      <SyncBanner />
      <UpdateBanner />
      <Routes>
        <Route
          path="/dashboard"
          element={
            <Dashboard
              onNavigate={navigate}
              onAddProduct={() => setAdding(true)}
              onReorder={setReordering}
              onReceive={setReceiving}
              onOrderBySupplier={() => setOrderingBySupplier(true)}
              onSearch={(query: string) => navigate("products", { query })}
            />
          }
        />
        <Route
          path="/products"
          element={<ProductsRoute newProductId={newProductId} onAddProduct={() => setAdding(true)} onNavigate={navigate} onReceive={setReceiving} onDelete={handleDelete} onDeleteMany={handleDeleteMany} />}
        />
        <Route
          path="/products/:id"
          element={<ProductRoute onNavigate={navigate} onReorder={reorderProduct} onReceive={setReceiving} onDelete={handleDelete} />}
        />
        <Route path="/movements" element={<StockMovements onNavigate={navigate} />} />
        <Route path="/orders" element={<SalesPage />} />
        <Route path="/deliveries" element={<Deliveries />} />
        <Route path="/ask" element={<Assistant />} />
        <Route path="/locations" element={<Locations onOpenLocation={(loc: string) => navigate("products", { loc })} />} />
        <Route path="/reports" element={can("viewReports") ? <Reports onOrderBySupplier={() => setOrderingBySupplier(true)} /> : <NotAllowed what="Reports" />} />
        <Route path="/settings" element={<Settings tab="business" />} />
        <Route path="/settings/suppliers" element={<Settings tab="suppliers" />} />
        <Route path="/settings/apps" element={<Settings tab="apps" />} />
        <Route path="/settings/plan" element={<Settings tab="plan" />} />
        <Route path="/settings/account" element={<Settings tab="account" />} />
        <Route path="/messages" element={teamMessages.on ? <Messages /> : <Navigate to="/settings/account" replace />} />
        <Route path="/start" element={<Navigate to={pageAfterSetup()} replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      </div>
      {location.pathname !== "/messages" && <SupportChat />}
      <BottomNav active={screen} onNavigate={navigate} />
      {reordering && (
        <ReorderDialog item={reordering} poNumber={nextPo} onOrder={handleOrder} onClose={() => setReordering(null)} />
      )}
      {adding && <AddProduct onAdd={handleAdd} onClose={() => setAdding(false)} />}
      {receiving && (
        <ReceiveOrder
          productId={receiving}
          onClose={() => setReceiving(null)}
          onDone={(message: string) => {
            setReceiving(null);
            setToast({ message });
          }}
        />
      )}
      {orderingBySupplier && (
        <OrderBySupplier
          onClose={() => setOrderingBySupplier(false)}
          onPlaced={(po) => {
            setOrderingBySupplier(false);
            setPlacedPo(po);
          }}
        />
      )}
      {placedPo !== null && <PoPlaced po={placedPo} onClose={() => setPlacedPo(null)} />}
      {toast && <Toast {...toast} onClose={closeToast} />}
      <AuthGate />
    </div>
  );
}

/** Sends the browser to the same page on stavoz.app */
function LeaveForMainSite({ path }: { path: string }) {
  useEffect(() => {
    goToMainSite(path);
  }, [path]);
  return null;
}
