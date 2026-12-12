# Stage 69 · Notifications when a character answers

Approved by Elad on 2026-12-12, with all four recommendations. The mockup (five scenes, desktop and iPhone) is in the project files as `next-up/stage-69-reply-notifications.html`.

## What's wrong today

- A character can take 10 to 60 seconds to answer. You have to keep the Talk page open and watch the dots.
- If you leave, the server already finishes and saves the reply (the stream route does not stop when the browser goes away), but nothing tells you it is ready.
- Worse, on iPhone, locking the phone or switching apps cuts the stream, and the page then shows "Yagon did not answer" even though the reply was saved. You only see it after reloading.
- Frontier is already an installable web app (manifest, icons, `display: standalone`, its own service worker), so web push can be added without anything new to install.

## What iPhone needs

Web push on iPhone works only for a web app added to the Home Screen (iOS 16.4 and later), and only after a tap asks for permission. So on your iPhone, once:

1. Open frontier.haviv.pro in Safari, tap Share, then **Add to Home Screen**.
2. Open Frontier from the new icon and sign in (the Home Screen app has its own sign-in).
3. Send a character a message and tap **Turn on** on the offer, then **Allow**.

Desktop Chrome, Edge, Firefox and Safari on Mac work from a normal tab.

## Proposed design

1. **Offer while waiting** (scene 1). The first time on each device that a reply is on its way, a small card under the thinking dots: "Get a notification when Yagon answers?" with Turn on / Not now. Turn on asks the browser (iPhone shows Apple's question), then the card says "On". Not now hides it on that device; Settings can still turn it on.
2. **In a Safari tab on iPhone** (scene 2) the same card explains Add to Home Screen instead, since Turn on can't work there.
3. **The notification** (scene 3). Title "Yagon answered", body the first line or two of the reply, Frontier's icon. Sent only when you are not looking at that conversation (page hidden, app in background, phone locked, or page closed). One per reply; a newer one for the same conversation replaces the older.
4. **Tapping it** (scene 4) opens that conversation scrolled to the new reply (reusing an open Frontier window when there is one). The Talk page also stops calling a dropped connection a failure: when the page comes back it reads the saved conversation and shows the answer.
5. **Settings › This device › Notifications** (scene 5): status for this device, a switch for Character replies, a switch for showing what they said (off = "Yagon answered" only, for a lock screen others can see), Send a test, the list of your devices with notifications on (each can be turned off), and plain steps when the browser or iPhone has blocked it.

**Phone vs desktop:** same pieces; on phone the Settings page is the single-column version. **Empty states:** no devices yet = the list says "None yet. Turn on from a conversation or here." **Keyboard:** the offer's buttons are in the tab order right after Stop; Escape doesn't dismiss it (it isn't a dialog).

## How it works (build notes)

- Server: `web-push` library. VAPID keys are made once by the server and kept with its data, so no Coolify step is needed (env vars `FRONTIER_VAPID_*` override them if set). Subscriptions stored per person per device; ones the push service reports gone (404/410) are removed.
- Routes: `GET /api/push/key`, `POST /api/push/subscribe`, `DELETE /api/push/subscribe`, `POST /api/push/test`, `GET /api/push/devices`.
- Who is looking: the Talk page tells the server when it is hidden or visible during a run (`visibilitychange`/`pagehide`); when the answer is saved the server sends a push if the stream is gone or the page said it was hidden.
- Service worker (`src/sw/sw.ts`): `push` shows the notification (tag = conversation, so they replace each other); `notificationclick` focuses an open Frontier window and navigates it, or opens a new one at the conversation.
- Talk page: on a dropped stream, re-read the conversation instead of showing the error card; the stream's first event carries the conversation id so a brand-new conversation can be found too.
- Tests: unit tests for the routes and "should we notify" rule; an e2e test with a fake push sender checking the offer, Settings, and the dropped-stream recovery.

## Decisions (recommendation first)

1. **Where to turn it on.** Recommended: the offer while waiting plus the Settings page. Alternative: Settings only (quieter, but you'd likely never find it).
2. **When to send.** Recommended: only when you're not looking at that conversation. Alternative: on every reply, even when the page is open.
3. **What it shows.** Recommended: who answered and their first line, with the Settings switch to hide the text. Alternative: only "Yagon answered", always.
4. **What else notifies.** Recommended: character replies only for now, built so other long waits (Ask answers, image art, imports) can be added later as their own switches. Alternative: include Ask answers and finished art now.

## As built

- Server: `apps/server/src/push/push.ts` (the `Push` store and sender, using `web-push`) and `push/routes.ts` (`GET /api/push`, `POST /api/push/devices`, `PATCH`/`DELETE /api/push/devices/:id`, `POST /api/push/devices/:id/test`). The state file is `state/push.json`. VAPID keys are made on first use, and `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` replace them (both or neither). The subject is the server's `PUBLIC_URL` when it is https.
- Character stream: each run keeps `{ me, away, open, result }`. `POST /characters/runs/:run/seen {away}` (reader) comes from `visibilitychange`/`pagehide` with `keepalive`. When the answer is saved and the stream is closed or the page said it was away, `notify()` sends "<Name> answered", the first ~180 characters, `url` `/p/<slug>/talk/<path>?talk=<id>` and `tag` `talk-<id>`. Finished runs stay readable for 10 minutes at `GET /characters/runs/:run`.
- Talk page: when a stream is cut after its `run` event (`offline`), `answerOf()` polls that run every 2s while the page is visible (for up to 10 minutes), then shows the saved answer. `?talk=<id>` opens that conversation.
- Worker (`src/sw/sw.ts`, `sw/notify.ts`): `push` shows the notification. `notificationclick` focuses an open Frontier window and posts `{type: "OPEN", url}`, which `App.tsx` navigates to, or opens a new window.
- Device side (`src/notifications.ts`): `support()` returns `home-screen` for iPhone/iPad outside standalone. `turnOn()` calls `Notification.requestPermission()` first, inside the tap, then subscribes with the server key and re-subscribes if the key changed. The offer is answered once per device (`frontier.notifications.offer` in localStorage).
- Settings › This device › Notifications uses the app's existing checkboxes in place of the mockup's switches.
- Tests: `apps/server/test/push.test.ts`, `apps/web/src/notifications.test.ts`, `apps/web/src/sw/notify.test.ts`, and e2e `apps/web/e2e/notify.spec.ts` (desktop). Headless Chromium reports notifications as denied and has no push service, so the e2e stubs the permission and covers the offer, the recovery from a cut stream, and Settings, but not a real subscription.
