/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Which version is running, in error reports: the commit Cloudflare or GitHub built
  define: {
    __RELEASE__: JSON.stringify((process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
  },
  plugins: [
    react(),
    // Stavoz Support (support.html) is its own installable app: keep only its own manifest there
    {
      name: 'support-manifest',
      enforce: 'post',
      generateBundle(_options, bundle) {
        const page = bundle['support.html']
        if (page && page.type === 'asset') page.source = String(page.source).replace(/\s*<link rel="manifest" href="\/manifest\.webmanifest"[^>]*>/, '')
      },
    },
    tailwindcss(),
    // Makes Stavoz installable on phones and computers, and lets it open without internet
    VitePWA({
      // src/main.tsx registers it: a new version is taken at once when Stavoz has just opened,
      // otherwise offered with a Refresh bar (UpdateBanner) so nothing half-typed is lost
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Stavoz',
        short_name: 'Stavoz',
        description: 'Simple inventory for small and home businesses',
        theme_color: '#0F1E3D',
        background_color: '#F5F6FA',
        display: 'standalone',
        start_url: '/dashboard',
        scope: '/',
        // Clicking the app's icon again goes back to the Stavoz window that's already open, instead of
        // opening another one (src/lib/launch.ts takes a shortcut's or link's address there)
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Scan', url: '/scan', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Products', url: '/products', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // The support chat's notifications (public/push-sw.js)
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Offline, any app address (/dashboard, /products/…) opens the saved app.
        // Never server addresses (Shopify's and Square's return links, /api/…/callback, must reach the server),
        // and never the blog, which is plain pages built after the app (scripts/blog.mjs)
        navigateFallback: '/index.html',
        // and never Stavoz inside the Shopify admin (/shopify), which the server sends with its own headers
        navigateFallbackDenylist: [/^\/api\//, /^\/support(\/|$)/, /^\/blog(\/|$)/, /^\/(sitemap\.xml|robots\.txt)$/, /^\/shopify(\/|$)/],
      },
    }),
  ],
  base: '/', // served at the root of https://stavoz.app by Cloudflare Pages
  // Three pages: the app (index.html), the same app inside the Shopify admin (shopify.html, at /shopify), and
  // Stavoz Support (support.html, at /support)
  build: {
    rolldownOptions: { input: { main: 'index.html', shopify: 'shopify.html', support: 'support.html' } },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    css: false,
  },
})
