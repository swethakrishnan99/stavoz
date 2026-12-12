---
title: How we built live chat with WebSockets on Cloudflare Durable Objects
description: How Stavoz's support chat and team messages work: WebSockets, Durable Objects with hibernation, reconnecting, no lost messages, read receipts and push notifications.
date: 2026-12-22
tags: Behind the build
---

Stavoz now has live chat in two places: **support chat** (shop owners talking to us) and **team Messages** (a shop's own team chat, plus a chat on each order and product). This post explains how it works under the hood: the choices, the problems, and how we solved them. It's a good example if you're building real-time features yourself.

## Why WebSockets, not polling

The simple way to build chat is **polling**: every few seconds, ask the server "anything new?". It's slow (a message waits up to the polling interval) and wasteful (almost every answer is "no").

A **WebSocket** is a connection that stays open, so the server can **push** a message the moment it arrives. It goes both ways, which chat needs: messages, "typing…" and read receipts all travel over the same connection. Server-Sent Events only push one way, so they would only cover half of it.

## One Durable Object per chat room

Stavoz runs on Cloudflare Workers. A Worker is stateless: each request might run on a different machine, so it can't hold open connections that need to talk to each other. **Durable Objects** solve that. A Durable Object is a small server with a name; every request for that name goes to the same instance, anywhere in the world.

- **Support chat:** one object holds every support conversation.
- **Team Messages:** one object **per business**, named after the business, so each shop's chats are kept apart.

Each object has its own **SQLite database** for conversations, messages, who has read what, and notification settings. It handles one thing at a time, so messages are saved and numbered in order with no race conditions.

## Hibernation: open connections that cost nothing

An open chat where nobody is typing shouldn't cost anything. With the **WebSocket Hibernation API**, the object accepts connections with `ctx.acceptWebSocket()` instead of `ws.accept()`. While nobody is sending anything, it goes to sleep, but the connections stay open. The next message wakes it up.

To keep connections alive through phone networks, the app sends `ping` every 25 seconds, and `setWebSocketAutoResponse` answers `pong` **without waking the object**.

## Signing in over a WebSocket

Browsers can't add an `Authorization` header to a WebSocket. Instead, the app sends its sign-in token as a **subprotocol** (`t.<token>`), and the Worker checks it before passing the connection on. The Worker checks who you are, and that you belong to the business. The client never decides which conversation it's in; the server does.

## Reconnecting without losing messages

Phones drop connections all the time: tunnels, elevators, switching from Wi-Fi to mobile data. The client handles it in three ways:

- **Backoff with jitter:** after a drop it retries after 1, 2, 4… up to 30 seconds, plus a little randomness so thousands of phones don't all reconnect in the same second. It also reconnects straight away when the device comes back online or the tab is opened again.
- **An outbox:** each message gets a client id (`cid`) and waits in an outbox until the server replies with an **ack**. After reconnecting, anything unacknowledged is sent again.
- **No duplicates:** the server remembers each `cid`, so a message sent twice is saved once. The sender sees a clock icon until the ack arrives, then a tick.

## Read receipts, typing and "Seen by"

Each person's "read up to message #N" is stored per conversation. One number per person is enough for blue ticks in one-to-one chats and "Seen by Priya, Jordan" in groups. "Typing…" is passed along live and never saved.

## Notifications when the app is closed

When someone isn't connected, the server sends a **Web Push** notification. That takes two standards, both done with the built-in WebCrypto (no libraries):

- **RFC 8291:** the message is encrypted for that one browser (an ECDH key exchange, HKDF, then AES-GCM), so the push service only sees scrambled bytes.
- **RFC 8292 (VAPID):** the request is signed with our own key, so the push service knows who's sending. The key pair is made once by the Durable Object and never leaves it.

A small service worker shows the notification, and opens the right chat when it's tapped.

Email is the backup. An alarm on the Durable Object emails support about messages unread for 10 minutes, and emails a shop owner a reply they missed while away, once per conversation.

## Keeping data tidy

The same alarm deletes old messages: after 30 days for support chats, and after a year for team chats. When someone leaves a business, they can no longer open its chats; membership is checked every time they connect.

## Testing it

The chat logic is kept separate from Cloudflare's APIs, so it runs in tests against Node's built-in SQLite, with a fake "hub" in place of real sockets. The push encryption is tested by **decrypting the result the way a browser does**, and the VAPID signature by verifying it with the public key.

## Try it

The [Stavoz demo](https://demo.stavoz.app) has team Messages with sample chats. In your own business, it's under **Messages**, and support chat is the round button at the bottom right. For the business side of team chat, read [team chat for small shops](/blog/team-chat-for-small-shops/).
