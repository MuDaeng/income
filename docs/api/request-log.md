# Request log

Every API request that reaches Nest leaves one `RequestLog` row (`libs/common/src/request-log/`, table `request_log`), so admins can see who called what, from which IP, and with which result. nginx access logs (GoAccess) have no user id; this table does.

## Recording (`apps/api/src/request-log.middleware.ts`)

- `RequestLogMiddleware` runs on every route (`*path`, applied in `ApiModule` after `RequestIpMiddleware`). It notes the arrival time and, on `res` `'finish'`, inserts one row through `RequestLogWriter.insert` (`RequestLogModule` from `@app/common`).
- The insert runs after the response is sent, without awaiting it in the request. Any error is only logged with `Logger.warn`; the request never fails or waits because of it.
- Columns: `requestedAt` (arrival), `ip` (`req.ip`, real client IP behind Nginx through `trust proxy`), `userId`, `method`, `url` (`req.originalUrl`, cut to 2,048 chars), `status` (final status code), `durationMs` (arrival → response finished), `userAgent` (cut to 512 chars).
- `userId` (no FK or relation):
  - `AuthGuard('jwt')`: `req.user.id` (`AuthUser`), also when `AdminGuard` then answers 403.
  - `AuthGuard('google')` callback: `req.user.id` (`User`).
  - `RefreshTokenGuard` (`/auth/access`, `/auth/reissue`): it does not set `req.user`, so it calls `setRequestLogUserId(req, sub)` with the verified `sub` (kept in a `WeakMap` keyed by the request; no `AsyncLocalStorage`, whose context is not reliable in the `'finish'` callback).
  - Not logged in, or the guard rejected the token (401): null.

## What is and is not recorded

- Recorded: every status that Nest answers, including 404 for unknown routes, 401/403 from guards, 429 from the throttler, 400 from validation and 500.
- Not recorded:
  - Responses that end in Nginx and never reach Nest (its own 301 redirects, 502/504 when the API is down, static files).
  - `OPTIONS` requests (CORS preflight; `enableCors` answers them before the middleware anyway).
  - Connections closed before the response finished (no `'finish'` event).
  - Request and response bodies (personal financial data, tokens).
- Paths starting with `/auth` keep only the path: the query (`code`, `state` of the Google callback) is removed.

## Retention

The batch job `request-log-cleanup` (04:00 KST) deletes rows older than 90 days, notification logs included (see `batch.md`). Admins read rows through `GET /admin/request-logs` (see `admin.md`).
