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
