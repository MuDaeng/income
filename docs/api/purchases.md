# Purchases: register, sell, list, edit, delete

Feature folder `apps/api/src/balance/` (`BalanceModule`). Writes go through `PurchaseWriter` (`balance/`: `append`, `sell`, `sellLifo`, `update`, `moveAccount`, `remove`, `removeByAccount`), called inside `BalanceService`'s `@Transactional()` methods after `AccountWriter.lockOwner` (see the sequence-number rule in `CLAUDE.md`).

All routes here are JWT. A row is identified by `securityId` + `purchaseDate` + `sequence` (`sequence` is numbered per user, security and purchase date across accounts; see `accounts.md`).

## `POST /balance`

`BalanceService.registerBalance`.

- Takes `securityCompany` (required) + optional `accountId`; the account comes from `AccountWriter.resolve` (see `accounts.md`).
- Looks the `Security` up to get its currency and truncates amount/price with `truncateByCurrency`.
- Optional `exchangeRate` (see Purchase exchange rate).
- Calls `SecurityRefresher.refresh` only after the `saveBalance` transaction has committed, so a failed registration never calls external APIs.

## Purchase exchange rate

`PurchaseDateBalance.exchangeRate` (nullable, KRW per USD, 6 decimals `ROUND_DOWN`, not `truncateByCurrency`) is the rate the user actually paid.

- `POST /balance` takes an optional `exchangeRate`:
  - `KRW` securities always store null (input ignored).
  - Others store the input, else the latest USD `closingRate` on or before `purchaseDate`, else null (registration still succeeds).
  - This is `PurchaseRateReader.resolveForSave(currency, input, date)` (`balance/purchase-rate.reader.ts`), shared with the broker imports.
- `POST /balance/sale` copies it to a split-off sold row and only merges into a sold row with the same `price`, `exchangeRate`, `basisDate` and sale terms (below).
- Every KRW conversion of a USD purchase cost (`GET /balance` `krwPurchaseAmount`/`krwAveragePrice`, `GET /balance/purchases`, `GET /balance/returns`) uses the stored rate, falling back to the latest USD rate on or before `purchaseDate` (none → 404 in `/balance` and `/balance/returns`).
- Evaluation amounts still use the latest rate (`/balance`) or the rate on or before `to` (`/balance/returns`), so FX gains are in the KRW totals.

### `PATCH /balance/purchases`

`BalanceService.updateExchangeRate`, body `{ securityId, purchaseDate, sequence, exchangeRate }`, changes one row's stored rate.

- Sold rows too.
- `exchangeRate: null` clears it so queries fall back again. The key is required; omitting it is 400.
- No row → 404. `KRW` security → 400.

## Selling

Sale terms (`balance/sale.ts` `SaleTerms`), stored on the sold row:

- `salePrice` (nullable): security currency, per share as of `saleDate`, truncated by currency (KRW integer, USD 6 decimals).
- `saleExchangeRate` (nullable): KRW per USD, 6 decimals. KRW securities always store null. The input is stored as is; without one it stays null and queries use the rate on or before `saleDate`, so a rate that is not collected yet is not frozen.
- `saleKind`: `TRADE` (default) or `TRANSFER_OUT` (shares moved to another broker, only set by the Toss import). A transfer out is not a sale: it has no price and is left out of every realized profit.

A `TRADE` row with `salePrice` null (rows sold before the column existed, or no input) is estimated when read, never written back: the latest close on or before `saleDate` (`SaleReader`, `balance/sale.reader.ts`). `saleDate` of a USD row is the US trading date, the same date the bars use (`POST /balance` checks the price against that date's bar, KIS sends the local date), so the lookup is not moved back a day (`tradePriceLookupDate`). KRW before 15:30 KST looks up to the day before. No close → the profit is unknown (null, or counted in `missingSaleCount`).

The entered `amount` is in shares as of `saleDate`. A split between the purchase and `saleDate` restates the row first, which changes its stored `amount`/`price` and sets `basisDate` (see `stock-splits.md`).

### `POST /balance/sale`

- Optional `salePrice`, `saleExchangeRate` (positive decimal string or null). Omitted `salePrice` → estimated.
- Keeps the source row's account.
- Only merges into a sold row of the same account and the same `price`, `exchangeRate`, `basisDate`, `salePrice`, `saleExchangeRate` and `saleKind`; otherwise splits off a sold row (copying the exchange rate).

### `POST /balance/sale/bulk`

Body `{ securityId, securityCompany, accountId?, amount, saleDate, salePrice?, saleExchangeRate? }`. The price and rate go on every row sold.

- Sells LIFO (newest purchase first, `PurchaseWriter.sellLifo`) from that account's unsold rows bought on or before `saleDate`.
- Held total < amount → 400 with nothing sold.
- Responds with an array.

### `PATCH /balance/purchases/sale`

`BalanceService.updateSale`, body `{ securityId, purchaseDate, sequence, salePrice, saleExchangeRate? }`, corrects one sold row. Rows are not merged or split.

- `salePrice` is required; null goes back to the estimate.
- `saleExchangeRate`: omitted keeps the stored rate, null clears it, ignored for KRW.
- No row → 404. Unsold row or a `TRANSFER_OUT` row → 400.

## `GET /balance`

- Reads `UserBalance` per account and keeps one row per security (`uniqueBySecurity`).
- Each item has its total `amount` and `accountAmounts` (same shape as `GET /balance/purchases`).
- `amount`, `accountAmounts` and the average prices are in shares as of the latest close's date (see `stock-splits.md`).
- `krwPurchaseAmount`/`krwAveragePrice` use the purchase exchange rate (above).
- Optional `accountId` filter.

## `GET /balance/purchases?securityId`

`BalanceService.getPurchases` lists the user's `PurchaseDateBalance` rows for one security.

- Newest `purchaseDate` first (then `sequence` desc), sold rows included.
- With the purchase exchange rate: the stored rate with `exchangeRateDate` null, else the fallback rate and its date; null for KRW.
- `price` is cut to 2 decimals for USD and to an integer for KRW (`ROUND_DOWN`). A row restated by a sale after a split keeps up to 6 decimals, since its price can be fractional (333.333333 KRW × 30).
- `purchaseAmount` = the cost in the security's currency (`purchaseCost`, truncated by currency). Use it instead of `amount × price`.
- Sold rows also have `saleKind`, `salePrice` (stored or estimated, `salePriceEstimated`), `saleExchangeRate` with `saleExchangeRateDate` (null date = stored rate, like `exchangeRateDate`), `realizedProfit` and `realizedReturnRate` (security currency, against the cost) and `realizedKrwProfit` (sale at the sale rate − cost at the purchase rate, so it includes the FX gain). All null for held rows and, except `saleKind`, for transfers out; `salePriceEstimated` is then false.
- `items[].amount`/`price` are the stored values, in shares as of `items[].basisDate` (`YYYY-MM-DD`, never null: the stored `basisDate`, else `purchaseDate`).
- `items[].adjustedAmount`/`adjustedPrice` = the same row after splits: as of today for held rows, so `adjustedAmount` is what can be sold today, and as of `saleDate` for sold rows. Equal to `amount`/`price` without a split (`adjustedPrice` keeps 6 decimals for USD). Don't compute the cost from `adjustedPrice`; it is rounded.
- `amount` = total held quantity as of today (unsold rows only, after the `accountId` filter).
- `accountAmounts` = `[{ accountId, securityCompany, accountType, amount }]` per account, unsold rows only, accounts with quantity > 0, account id order (`accountAmountsOf` in `balance/account-amount.ts`), also as of today.
- Each item has `accountId`, `securityCompany`, `accountType`.

## `DELETE /balance/purchases?securityId&purchaseDate&sequence`

204, `BalanceService.deletePurchase`. Deletes one mis-registered `PurchaseDateBalance` row of the user.

- Sold rows too. None → 404.
- `sequence` is only unique within a `purchaseDate`, so all three are required.
- When the security has no rows left in that account, its `UserBalance` is deleted too (`PurchaseWriter.remove` / `removeByAccount` delete the `UserBalance` of that account only).
- Other rows' sequences are not renumbered.

## `PATCH /balance/purchases/account`

`BalanceService.updatePurchaseAccount`, body `{ securityId, purchaseDate, sequence, accountId }`. Moves one row to another of the user's accounts; use it for transfers to another broker.

- Sold rows too, no merge/split, sequence unchanged.
- `PurchaseWriter.moveAccount` uses `update` because `accountId` is part of the PK, creates the target `UserBalance` and deletes the source one when it empties.

## `PurchaseBalanceResponse`

The writes that return purchase rows (`POST /balance`, `POST /balance/sale`, `POST /balance/sale/bulk` (array), `PATCH /balance/purchases`, `PATCH /balance/purchases/sale`, `PATCH /balance/purchases/account`) respond with `PurchaseBalanceResponse` (`balance/restapi/dto/purchase-balance.dto.ts`):

- The `PurchaseDateBalance` columns `userId`, `accountId`, `securityId`, `purchaseDate`, `sequence`, `amount`, `price`, `saleDate`, `exchangeRate`, `salePrice`, `saleExchangeRate`, `saleKind` (stored values, null for an unsold row), `createdAt`, `updatedAt`.
- Copied by `toPurchaseBalanceResponse` in `BalanceService`; never the `userBalance` relation. `basisDate` is not included; read it from `GET /balance/purchases`.
