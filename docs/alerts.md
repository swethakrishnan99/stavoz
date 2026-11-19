# Hearing about problems before customers do

## Error emails

The server emails you:
- **every morning** (13:00 UTC, 8 or 9 a.m. in Toronto) a summary of the last day's errors, if there were any;
- **straight away** if 20 or more errors happen within an hour.

Each line says what went wrong, how often, where, and in which version. No customer details are in them
(the server removes those before saving errors). All of them: Supabase → Table Editor → `app_errors`.

Setup (once):
1. Cloudflare → stavoz.app → Email → Email Routing → **Destination addresses**: make sure your own inbox
   (the one hello@stavoz.app forwards to) is listed and **verified**.
2. Cloudflare → Workers → stavoz → Settings → Variables and Secrets: add a variable `ALERT_EMAIL_TO` with
   that address.

The sender is `alerts@stavoz.app`; nothing else to set up. If `ALERT_EMAIL_TO` isn't set, nothing is sent.

## Uptime monitor

`https://stavoz.app/api/health` answers `{"ok":true}` when the server and the database work, and an error
when they don't. Point a free monitor at it, for example UptimeRobot (uptimerobot.com, free plan):
**New monitor → HTTP(s) → URL `https://stavoz.app/api/health` → every 5 minutes**, with your email (and
the phone app) as the alert contact.
