import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App'
import InventoryProvider from './state/InventoryProvider'
import TeamChatProvider from './state/TeamChatProvider'
import ErrorBoundary from './components/ErrorBoundary'
import AuthProvider from './state/AuthProvider'
import { installErrorReporting } from './lib/errorReport'
import { registerSW } from 'virtual:pwa-register'
import { nothingShownYet, updateReady } from './lib/appUpdate'
import { handleLaunches } from './lib/launch'

// Plain addresses like https://stavoz.app/products/ING-0012. Cloudflare Pages serves index.html for any
// path that isn't a file, so a refresh or a shared link opens the right page.
// Links saved from before used #/ (https://stavoz.app/#/products): move them to the plain form.
// Sign-in email links end in #access_token=…, which doesn't start with #/, so they're left alone.
if (window.location.hash.startsWith('#/')) {
  window.history.replaceState(null, '', window.location.hash.slice(1))
}

// A server address (like Shopify's /api/shopify/callback?code=…) opened as the app: an older offline copy
// caught it before the server could. Drop that copy and ask the server again; the code hasn't been used yet.
const serverAddress = window.location.pathname.startsWith('/api/')
if (serverAddress) {
  const again = () => window.location.reload()
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((r) => r.unregister()))).then(again, again)
  else again()
}

// Opened from Shopify (after installing the app, or "Open app" in Shopify): the address carries
// ?shop=…&hmac=…, signed by Shopify. Keep it for the Shopify card in Settings, which finishes connecting,
// and go there before anything else can redirect.
if (!serverAddress) {
  const q = new URLSearchParams(window.location.search)
  if (q.has('hmac') && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(q.get('shop') ?? '') && !window.location.pathname.startsWith('/api/')) {
    try {
      sessionStorage.setItem('stavoz.shopifyLaunch', window.location.search.slice(1))
    } catch {
      // no storage: the owner can still use Connect Shopify
    }
    window.history.replaceState(null, '', '/settings/apps')
  }
}

installErrorReporting()

// The offline copy. Without this, Stavoz opened the version saved last time, and the newest only after a
// refresh. A newer version found in the first seconds after opening, while only the loading logo shows, is
// taken at once (nobody sees the reload). Once the app is on screen, a reload would flash it (app, logo,
// app again, as after coming back from Shopify's page), so the Refresh bar offers it instead. An open tab looks for one every half hour and when it's looked at again.
const openedAt = Date.now()
if (!serverAddress && 'serviceWorker' in navigator) {
  const update = registerSW({
    onNeedRefresh() {
      if (Date.now() - openedAt < 8000 && nothingShownYet()) void update(true)
      else updateReady(() => void update(true))
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine) registration.update().catch(() => {})
      }
      setInterval(check, 30 * 60 * 1000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })
}

// (Don't start the app on a server address: it would move to the dashboard before the reload.)
if (!serverAddress) createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <InventoryProvider>
            <TeamChatProvider>
              <App />
            </TeamChatProvider>
          </InventoryProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)

// Clicking the installed app's icon again: back to this window, and to a shortcut's page if one was chosen
handleLaunches()
