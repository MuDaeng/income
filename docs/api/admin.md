# Admin API

`AdminModule` (`apps/api/src/admin/`) is an exception to the entity-domain folder rule: it gathers admin features.

- The controller is protected with `@UseGuards(AuthGuard('jwt'), AdminGuard)`.
- `AdminGuard` (`admin/restapi/admin.guard.ts`) throws 403 unless `req.user.rules` includes `admin`.
- Admins are granted only in the DB (see `auth.md`, User rules).

## `GET /admin/batch-histories?name&status&limit`

`AdminService.getBatchHistories`. `limit` 1–100, default 20. Returns `BatchHistory` rows newest `startedAt` first (see `batch.md`).

## `GET /admin/request-logs?from&to&ip&userId&statusGroup&path&beforeId&limit`

`AdminService.getRequestLogs`, query `admin/restapi/dto/request-log.schema.ts`. Returns `RequestLogItemDto[]` = `[{ id, requestedAt, ip, userId, method, url, status, durationMs, userAgent }]` (`ip`, `userId`, `userAgent` nullable), newest `id` first. What gets recorded is in `request-log.md`.

- `from`/`to` ('YYYY-MM-DD', optional, inclusive, `isOrderedDateRange`): KST date of `requestedAt`; `from` 00:00:00 to `to` 23:59:59 through `dateRangeFilter`. The response is an array, so they are not echoed back.
- `ip` (1–45 chars): exact match. `userId` (positive int): exact match.
- `statusGroup` ('2'|'3'|'4'|'5'): `status` between n00 and n99.
- `path`: prefix match on `url` (`Like('<path>%')`, with `%`, `_`, `\` escaped).
- `beforeId` (positive int): cursor, rows with `id < beforeId`. Pass the last `id` of the previous page.
- `limit` 1–200, default 50.

## `GET /admin/security-searches/price`

`AdminService.getPriceSearches`. Returns every `SecuritySearch` row with `type = PRICE` as `[{ securityId, name, symbol, lastSearchDate, createdAt, updatedAt }]`, newest `lastSearchDate` first (then `securityId`).

`SecuritySearch` has no relation to `Security`, so names and symbols come from a second `find` by `In(ids)` (both null if the security is missing).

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

## High-dividend companies (고배당기업)

A company registered here makes its dividends of that payment year count as 고배당기업 dividends (조세특례제한법 §104의27) in the `/tax-reserve` comparison (`tax-reserve.md`). No API gives this flag, so an admin copies it from the KIND list (https://kind.krx.co.kr/valueup/dividend.do?method=valueupHighDividendMain). Entity `HighDividendCompany` (`libs/common/src/security/high-dividend-company.entity.ts`), PK `securityId` + `year`.

### `GET /admin/high-dividend-companies`

`AdminService.getHighDividendCompanies` → `[{ securityId, name, symbol, year, memo, createdAt, updatedAt }]`, newest `year` first, then `securityId`. `name` and `symbol` are null if the security is missing.

### `POST /admin/high-dividend-companies`

201, body `admin/restapi/dto/high-dividend-company.schema.ts` = `{ securityId, year, memo? }`. `year` is the payment year, 2026–2029 (400 outside).

- Unknown security → 404.
- Anything but a KRW `SecurityType.STOCK` → 400 (`isDomesticStock`): the law leaves out ETFs, REITs, investment companies and foreign corporations.
- Upserts by (`securityId`, `year`) and overwrites `memo` (omitted = null).

### `DELETE /admin/high-dividend-companies?securityId&year`

204. None → 404.

## Stock splits

See `stock-splits.md`. `ratioFrom` old shares become `ratioTo` new shares.

### `GET /admin/stock-splits`

`AdminService.getStockSplits` → `[{ securityId, name, symbol, effectiveDate, ratioFrom, ratioTo, source, createdAt, updatedAt }]`, newest `effectiveDate` first (then `securityId`). Collected rows (`source` `KIS`/`MASSIVE`) are included with `MANUAL` ones. Ratios are decimal strings without trailing zeros (`'10'`). `name` and `symbol` are null if the security is missing.

### `POST /admin/stock-splits`

201, body `admin/restapi/dto/stock-split.schema.ts` = `{ securityId, effectiveDate, ratioFrom, ratioTo }` (ratios: decimal strings > 0, at most 6 decimals and 14 characters). `KRW` and `USD`.

- Unknown security → 404.
- Upserts by (`id`, `effectiveDate`) as `MANUAL`, overwriting a collected row too; collection never changes it again.
- To neutralise a wrong collected split, register it as 1 → 1.

### `DELETE /admin/stock-splits?securityId&effectiveDate`

204. None → 404. A collected row (`KIS`/`MASSIVE`) → 400, since the next collection would bring it back.

Deleting a `MANUAL` row that replaced a collected one brings the collected row back only while it is in the collection range (US: last 2 years; KRW: last year). Register it again otherwise.
