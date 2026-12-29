# Web push notifications

Users agree per notification type and register each browser; the batch sends. Entities, the sender and the push client are in `libs/common` because both apps send (`notification/`, `client/web-push/`); the API is `apps/api/src/notification/`, the batch part `apps/batch/src/notification/`.

## Turning it on (VAPID keys)

`web-push.config.ts` reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (from `npx web-push generate-vapid-keys`, a separate pair per environment) and `VAPID_SUBJECT` (an `https:` or `mailto:` contact that push services see). While any of them is missing or empty the whole feature is off: `enabled` is false, registering and testing answer 409, the `notifications` job records `{ "skipped": true }` as `SUCCESS`, and failed jobs notify nobody. Consents can still be read and changed.

Changing the key pair later invalidates every stored subscription: browsers must subscribe again with the new public key.

## Data

- `NotificationConsent`, PK `(userId, type)`: `agreed`, `agreedAt` (last time agreed, kept after withdrawing), `withdrawnAt` (null while agreed). No row = not agreed.
- `PushSubscription`, PK `(userId, endpointHash)` (sha256 hex of `endpoint`): `endpoint`, `p256dh`, `auth`. `endpointHash` is also unique on its own, so one browser belongs to one user.
- `NotificationLog`, PK `(userId, type, dedupeKey)`: `sentAt`. Deleted after 90 days by `request-log-cleanup` (see `batch.md`).

All are deleted with the user. Anyone who knows `endpoint`, `p256dh` and `auth` can address that device, so they never appear in responses, logs or `RequestLog`:

- They are only accepted in a request body (`RequestLog` stores the URL). That is why deleting is a `POST` and not a `DELETE` with a query.
- A database error object carries the SQL values and Nest logs unknown errors with their properties, so `registerSubscription` logs only the error code and answers 500.
- `WebPushClient` logs only the push service host and the status code (`WebPushError` contains the endpoint).

## API

All JWT.

### `GET /notifications/settings`

`{ enabled, publicKey, types: [{ type, agreed, agreedAt }] }`. `publicKey` is null when `enabled` is false. `agreedAt` is null unless agreed. `BATCH_FAILED` is listed only when the access token's rules include `admin`.

### `PUT /notifications/consents`

Body `{ type, agreed }` → the updated `{ type, agreed, agreedAt }`. The same state again keeps the times. `BATCH_FAILED` without `admin` → 403.

### `PUT /notifications/subscriptions`

Body = `PushSubscription.toJSON()` as is: `{ endpoint, keys: { p256dh, auth } }` (unpadded base64url; other keys ignored) → 204. Off → 409.

- The same browser registered by another user moves to the caller, so a shared PC does not show the previous user's notifications.
- At most 10 per user (`MAX_SUBSCRIPTIONS_PER_USER`); beyond that the ones registered longest ago are deleted. Browsers drop subscriptions without telling the server, so rejecting would lock out a real device.
- Runs in one transaction after `AccountWriter.lockOwner`.

The server sends requests to `endpoint`, so only known push services are accepted (`isPushEndpoint`, checked again before sending), 400 otherwise:

| Host | Browser | Source |
|---|---|---|
| `fcm.googleapis.com` | Chrome and other Chromium browsers | [Chrome developers](https://developer.chrome.com/blog/web-push-interop-wins) |
| `*.push.services.mozilla.com` | Firefox | Mozilla autopush (`updates.push.services.mozilla.com`) |
| `*.notify.windows.com` | Edge on Windows | [WNS overview](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/wns-overview): check the domain, the subdomain can change |
| `*.push.apple.com` | Safari, iOS home screen apps | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |

The address must literally start with `https://<host>/`, so ports (`:443` too), user info, a trailing dot and similar spellings are rejected. Redirects are not followed.

### `POST /notifications/subscriptions/delete`

Body `{ endpoint }` → 204, also when there is no such subscription or it belongs to someone else (nothing is deleted then). Works while the feature is off. The frontend calls it before logging out.

### `POST /notifications/test`

Sends a test notification to all of the caller's devices, whatever they agreed to → 200 `{ sent, expired, failed }` (device counts; all 0 without a device). 5 per minute (`NOTIFICATION_TEST_THROTTLE`), off → 409.

## Payload

`{ title, body, url }`. `url` is a path inside the app. The text shows on lock screens: it has security names and, by the user's decision, the after-tax dividend total of `EX_DIVIDEND` and `DIVIDEND_PAID`, but never quantities. Amounts are not written to logs, `NotificationLog` or `BatchHistory`.

## Sending (`NotificationSender.notify`)

1. No device → nothing, and nothing is claimed.
2. Insert the `NotificationLog` row. If it exists, someone else sent it: stop. The PK makes this safe for concurrent runs.
3. Read the consent again (and the `admin` rule in the DB for `BATCH_FAILED`), then send to every device.
4. 404 or 410 → the subscription is deleted. Anything else (3xx, 4xx, 5xx, 10 s timeout) is counted as `failed` and logged; the subscription stays.

The claim is not released when every device fails: a timed-out request may still have been delivered, and a second copy is worse than a missed one. There is no retry. Push services keep an undelivered message for 12 hours (`TTL`).

## Dividend notifications (`notifications` job, 08:30 KST)

One message per type, user and day (`dedupeKey` = Korean date), listing up to 3 securities and "외 n종목". Only stored cash dividends are used; the job calls no market data API.

### Amount

The body of `EX_DIVIDEND` and `DIVIDEND_PAID` starts with the after-tax total the user receives from all listed dividends (`dividend-amount.ts`), e.g. "세후 약 12,340원 (달러 배당 $8.52 포함). 애플, 코카콜라. …".

- Same calculation as `/balance/dividends`: `entitledShares` and `dividendPayout` (split conversion, accounts under a cent dropped, tax only in `NORMAL` accounts, tax-free ranges), each dividend converted and truncated to won, then summed. See `dividends.md`.
- USD converts at the latest rate on or before the day of the message. 약, because the broker applies its own rate.
- US securities only: "세후 약 12,340원 ($8.52)". Domestic only: "세후 약 12,340원".
- No rate stored: "세후 약 $8.52", or "세후 약 12,340원과 $8.52" with domestic dividends.
- `EX_DIVIDEND` puts "지금 보유 수량이면" in front, because buying or selling that day changes it.
- Nothing to receive (every account under a cent): no amount sentence.
- Dollars are rounded to 2 decimals like the screens. Dividends without an amount or a payment date are never stored, so the total covers every listed security.

### `EX_DIVIDEND`

Sent on the last day to buy, i.e. the trading day before `exDividendDate` in the security's own market (Friday for a Monday ex-date, earlier when a stored holiday lies between; see Trading days in `securities.md`), to users with an entitled purchase row (`isEntitled`). The title says 내일 or the date.

US securities follow the same rule with US dates. The US session of date D opens at 22:30/23:30 KST on D, after the 08:30 message of D, so the message of the day before the ex-date arrives before the last session that counts.

### `DIVIDEND_PAID`

Sent on `paymentDate` to users who were entitled on the ex-date, even if they sold since. It is not a deposit check, so the text says 예정. For US securities `paymentDate` is the US date and brokers credit it later.

### `DIVIDEND_CUT`

Sent to current holders when a dividend row first stored between yesterday 08:30 and today 08:30 KST (`createdAt`), paid today or later and not special, is a cut (`dividend-cut.ts`). Amounts are converted to today's share count first. A cut is 10% or more below the usual amount:

- More than 6 payments a year (monthly, weekly): the lowest of the last 5 payments. Covered-call ETFs change every month, so comparing with the previous payment would notify often. Fewer than 5 earlier payments → no judgement.
- Otherwise the same payment last year (within 15 days), so a smaller interim dividend after a large year-end one is not a cut. When the last year only stayed level or moved in one direction there is no seasonal pattern, and the previous payment is used. No payment a year earlier → no judgement (this also covers the first month after switching from quarterly to monthly).
- A domestic security whose dividends were collected for the first time in that window (`SecuritySearch` `INCOME` row created since yesterday 08:30) is left out: its older announcements are all stored at once and are not news.
- When the previous payment was already a cut and this one is not lower, nothing is sent, so one cut is reported once.

Payment counts come from `countPerYear`, shared with the dividend forecast.

### Limits

- A holiday that is not stored yet (declared at short notice, or the `market-holidays` job was down) is not skipped, so the message can come on that holiday, too late to buy. Only weekends are skipped while nothing is stored.
- Domestic announcements are stored by the 07:45 `domestic-dividends` job (or earlier by a query API). One that KIS adds later that morning is noticed the next day. When a security was not collected for a while (the job was down, or everyone had sold it), older announcements count as new on the day it is collected again.
- When KIS or Massive moves a payment date, the row moves with it at the next collection (`DividendWriter`, see `securities.md`), so `DIVIDEND_PAID` comes on the new date only. A date moved after the notification was sent still gives a second one on the new date.
- A day on which the job did not run is not made up for.
- A changed amount on a dividend already stored is not a new announcement.

## `BATCH_FAILED`

When a job fails, `BatchFailureNotifier` tells the agreed admins its name, not the error. Once per job and day (`dedupeKey` = `<job>:<date>`). It runs after the history is saved, never throws and is not a job itself, so it can neither change the job's result nor trigger itself; a failed `notifications` job is reported the same way. If the batch process is down, nothing is sent.
