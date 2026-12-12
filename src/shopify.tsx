// Stavoz inside the Shopify admin (/shopify): the same app, signed in by Shopify (see lib/embedded.ts)
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "./index.css";
import App from "./App";
import InventoryProvider from "./state/InventoryProvider";
import TeamChatProvider from "./state/TeamChatProvider";
import ErrorBoundary from "./components/ErrorBoundary";
import EmbeddedAuthProvider from "./state/EmbeddedAuthProvider";
import { installErrorReporting } from "./lib/errorReport";
import { setEmbedded } from "./lib/embedded";

setEmbedded(true);
installErrorReporting();

// Shopify opens /shopify?shop=…&host=…&embedded=1: start on the dashboard, keeping the query App Bridge reads
if (window.location.pathname === "/shopify" || window.location.pathname === "/shopify/") {
  window.history.replaceState(null, "", `/shopify/dashboard${window.location.search}`);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter basename="/shopify">
        <EmbeddedAuthProvider>
          <InventoryProvider>
            <TeamChatProvider>
              <App />
            </TeamChatProvider>
          </InventoryProvider>
        </EmbeddedAuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);
