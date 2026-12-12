# Admin API

`AdminModule` (`apps/api/src/admin/`) is an exception to the entity-domain folder rule: it gathers admin features.

- The controller is protected with `@UseGuards(AuthGuard('jwt'), AdminGuard)`.
- `AdminGuard` (`admin/restapi/admin.guard.ts`) throws 403 unless `req.user.rules` includes `admin`.
- Admins are granted only in the DB (see `auth.md`, User rules).

## `GET /admin/batch-histories?name&status&limit`

`AdminService.getBatchHistories`. `limit` 1–100, default 20. Returns `BatchHistory` rows newest `startedAt` first (see `batch.md`).

## `GET /admin/security-searches/price`

`AdminService.getPriceSearches`. Returns every `SecuritySearch` row with `type = PRICE` as `[{ securityId, name, lastSearchDate, createdAt, updatedAt }]`, newest `lastSearchDate` first (then `securityId`).

`SecuritySearch` has no relation to `Security`, so names come from a second `find` by `In(ids)` (`name` null if the security is missing).

## `GET /admin/client-tokens`

`AdminService.getClientTokens`. Returns `[{ clientType, updatedAt }]` from `ClientToken`, newest `updatedAt` first.

- The token itself is never returned (`select` excludes it).
- `updatedAt` changes only when a token is issued and saved (`KisClient`), not on every call that reuses it.

## Tax-free dividend ranges

See `dividends.md` (Tax-free dividends). `from`/`to` are record dates.

### `GET /admin/tax-free-dividends`

`AdminService.getTaxFreeDividends` → `[{ securityId, name, from, to, memo, createdAt, updatedAt }]` in `securityId`, `from` order. Names come from a second `find` (null if missing).

### `POST /admin/tax-free-dividends`

201, body `admin/restapi/dto/tax-free-dividend.schema.ts` = `{ securityId, from, to?, memo? }` (`isOrderedDateRange`).

- Unknown security → 404.
- Non-`KRW` → 400 (US withholding is unaffected).
- Upserts by (`id`, `fromDate`) and overwrites `toDate`/`memo` (omitted = null).

### `DELETE /admin/tax-free-dividends?securityId&from`

204. None → 404.
