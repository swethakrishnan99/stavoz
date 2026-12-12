# Live support chat (WebSockets)

Shop owners chat with Stavoz support from the "Chat with us" button in Stavoz. Support answers from
**Stavoz Support**, a separate app at **admin.stavoz.app** (served as `/support`; on stavoz.app that
address isn't used and opens the home page) that has only the chats. It has its own page
(`support.html`, `src/support.tsx`) and its own installable manifest (`public/support.webmanifest`), so it
gets its own icon on a phone. It uses the same sign-in as Stavoz.

## How it fits together

```
Shop owner's browser ──┐                       ┌── Support inbox (/support)
  "Chat with us"       │  wss://stavoz.app     │   phone / computer
                       ▼  /api/support/…       ▼
              Cloudflare Worker (worker/support.ts)
              checks the sign-in token and the business
                       │
                       ▼
        Durable Object "SupportChat" (one, named "support")
        • keeps every open WebSocket (Hibernation API)
        • SQLite: convs, msgs, push subscriptions, settings
        • alarm: emails that are due, deleting messages after 30 days
                       │
           ┌───────────┴────────────┐
           ▼                        ▼
   Web Push (webpush.ts)      Email: Resend (to owners),
   phone notifications        Cloudflare Email (to support)
```

- **Connecting.** The app opens `wss://stavoz.app/api/support/chat?b=<business>` (owner) or
  `/api/support/inbox` (support). A browser can't add headers to a WebSocket, so the sign-in token is sent
  as a subprotocol (`t.<token>`). The Worker checks it with Supabase, checks the person belongs to the
  business (or is one of `SUPPORT_AGENTS`), then passes the connection to the Durable Object.
- **One place for state.** Every connection goes to the same Durable Object, so it's the single source of
  truth. It saves the message in its SQLite database and sends it on to the right sockets, found by tag
  (`agent`, `conv:<business>`). It's single-threaded, so messages are never saved out of order.
- **Hibernation.** The object uses `ctx.acceptWebSocket()`, not `ws.accept()`. While nobody is typing it
  sleeps, the connections stay open, and Cloudflare doesn't bill for the time. The app pings every 25
  seconds, and `setWebSocketAutoResponse` answers `pong` without waking the object.
- **Reconnecting** (`src/lib/supportChat.ts`). When the connection drops, the app tries again after 1, 2,
  4… up to 30 seconds, plus a random bit so thousands of clients don't all retry at the same moment. It
  also tries straight away when the device is back online or the tab is looked at again.
- **No lost or doubled messages.** Each message gets a client id (`cid`). It waits in an outbox until the
  server acknowledges it (`ack`) and is sent again after reconnecting. The server ignores a `cid` it
  already has.
- **Read ticks and "typing…"**. `read` events store the last message id each side has seen. Ticks turn
  blue up to that id. `typing` is passed on and never saved.
- **Notifications.** Web Push follows RFC 8291 (the message is encrypted for that one browser) and RFC 8292
  (VAPID: the request is signed with Stavoz's key). It's built only with WebCrypto, no libraries. The key
  pair is made by the Durable Object on first use and stays there. The service worker
  (`public/push-sw.js`) shows the notification unless Stavoz is already open on screen.
- **Email backup.** One alarm handles every timer. Support gets an email if a message is unread for 10
  minutes. The owner gets an email if a reply is unseen for 2 minutes while they're away. It's one email
  per conversation until it's read.
- **Keeping it.** Support sees 30 days of history. The owner's chat box starts fresh after 2 days with no
  messages.

## Questions an interviewer might ask

- **Why WebSockets and not polling?** Polling asks "anything new?" every few seconds. It's slow (up to the
  polling interval) and wasteful (most answers are "no"). A WebSocket stays open, so the server pushes a
  message the moment it arrives. Server-Sent Events would cover server → client, but a chat sends both
  ways, including typing and read events.
- **How does it scale?** Today all chats go to one object, which is fine for a support inbox with hundreds
  of shops. To grow further, use one Durable Object per conversation, plus a small "inbox" object that
  holds only the summaries.
- **What happens if the connection drops in the middle of sending?** The message stays in the outbox. It's
  sent again after reconnecting, and the server ignores the repeat because of the `cid`. The UI shows a
  clock until the `ack` arrives.
- **How is it secured?** It's always `wss://`. The token is checked on connect, along with membership of the
  business. The server decides which conversation an owner belongs to, never the client. The inbox only
  opens for agent emails. Messages are capped at 2,000 characters.
- **Why does an iPhone need the app on its Home Screen for notifications?** That's Apple's rule for web
  apps: Web Push only works for websites added to the Home Screen.
- **What would you add next?** Attachments (photos of a problem), shared canned replies, an "assigned to"
  field when there's more than one agent, and end-to-end tests with a real Durable Object (Miniflare).

## Setting it up

- Nothing to install. The Durable Object is in `wrangler.jsonc` and works on the Workers Free plan.
- **Signing in to Stavoz Support** is separate from shop accounts (`worker/admin.ts`): type your email and
  Stavoz emails a 6-digit code (Resend). It works for 10 minutes, at most one a minute, and 5 wrong tries block
  it. The session lasts 30 days on that device and stops working as soon as the email is removed from
  `SUPPORT_AGENTS`. It's signed with a key made from `SUPABASE_SERVICE_KEY`, so nothing new to set up. The
  admin dashboard will use the same login.
- **admin.stavoz.app:** in Cloudflare, Workers → stavoz → Settings → Domains & Routes → Add → Custom domain →
  `admin.stavoz.app`. Same Worker, no extra cost. Its home page opens the staff app (a small script in
  `index.html`). For an extra lock before the admin dashboard, put Cloudflare Access (Zero Trust, free for
  small teams) in front of it.
- **Install Stavoz Support:** open admin.stavoz.app on your phone and sign in. Then choose Add to Home
  Screen (iPhone: Share → Add to Home Screen) and tap Notify me.
- **Support agents:** set `SUPPORT_AGENTS` (emails, comma-separated) in Cloudflare as a **Secret**, not Text:
  the `vars` in `wrangler.jsonc` replace Text variables on every deploy. Without
  it, the inbox is for `ALERT_EMAIL_TO`. It can be any email; it doesn't need a Stavoz shop account.
- **Emails** use the existing `RESEND_API_KEY` (to owners) and `ALERT_EMAIL` (to support).
