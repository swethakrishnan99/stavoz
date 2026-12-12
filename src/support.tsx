// Stavoz Support (/support): a separate app with only the support chats, for the people who answer them.
// Its own page (support.html) and its own installable app (public/support.webmanifest), so on a phone it has
// its own icon and opens straight to the chats. Same sign-in as Stavoz.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";
import "./index.css";
import AuthProvider from "./state/AuthProvider";
import ErrorBoundary from "./components/ErrorBoundary";
import SupportApp from "./components/SupportApp";
import { installErrorReporting } from "./lib/errorReport";

installErrorReporting();
// The same service worker as Stavoz: it shows the chat's notifications (public/push-sw.js)
if ("serviceWorker" in navigator) registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <SupportApp />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);
