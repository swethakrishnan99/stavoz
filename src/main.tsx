import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App'
import InventoryProvider from './state/InventoryProvider'
import ErrorBoundary from './components/ErrorBoundary'
import AuthProvider from './state/AuthProvider'

// Plain addresses like https://stavoz.app/products/ING-0012. Cloudflare Pages serves index.html for any
// path that isn't a file, so a refresh or a shared link opens the right page.
// Links saved from before used #/ (https://stavoz.app/#/products): move them to the plain form.
// Sign-in email links end in #access_token=…, which doesn't start with #/, so they're left alone.
if (window.location.hash.startsWith('#/')) {
  window.history.replaceState(null, '', window.location.hash.slice(1))
}

// Opened from Shopify (after installing the app, or "Open app" in Shopify): the address carries
// ?shop=…&hmac=…, signed by Shopify. Keep it for the Shopify card in Settings, which finishes connecting,
// and go there before anything else can redirect.
{
  const q = new URLSearchParams(window.location.search)
  if (q.has('hmac') && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(q.get('shop') ?? '') && !window.location.pathname.startsWith('/api/')) {
    try {
      sessionStorage.setItem('stavoz.shopifyLaunch', window.location.search.slice(1))
    } catch {
      // no storage: the owner can still use Connect Shopify
    }
    window.history.replaceState(null, '', '/settings')
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <InventoryProvider>
            <App />
          </InventoryProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
