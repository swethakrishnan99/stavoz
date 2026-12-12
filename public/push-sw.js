// Notifications for the support chat (Web Push), added to the app's service worker (vite.config.ts
// "importScripts"). The server sends { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'Stavoz', body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    (async () => {
      // Stavoz is open and in front: the chat shows it already
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (windows.some((w) => w.focused && w.visibilityState === 'visible')) return
      await self.registration.showNotification(data.title || 'Stavoz', {
        body: data.body || '',
        tag: data.tag || 'stavoz-chat',
        renotify: true,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { url: data.url || '/dashboard?chat=1' },
      })
    })(),
  )
})

// Tapping it opens the chat: in the Stavoz window that's already open, or a new one
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/dashboard', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const app = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (app) {
        await app.focus()
        return app.navigate(url).catch(() => undefined)
      }
      return self.clients.openWindow(url)
    })(),
  )
})
