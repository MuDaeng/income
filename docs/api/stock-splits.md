# Stock splits

A split or reverse split must not change the value, cost, return or dividends of a position. Prices are stored as traded (unadjusted) and purchase rows as bought, so every calculation converts share counts to the date of the price it uses.

## Data

- `StockSplit` (`libs/common/src/security/stock-split.entity.ts`, table `stock_split`): PK `id` = ISIN + `effectiveDate`, `ratioFrom` old shares become `ratioTo` new shares (10-for-1 split = 1 → 10, 1-for-10 reverse split = 10 → 1), `source` `KIS` / `MASSIVE` / `MANUAL`. `effectiveDate` is the first day traded at the new price (US date for US securities).
- `PurchaseDateBalance.basisDate` (nullable): the date whose share count `amount`/`price` are in. Null = `purchaseDate`. Only a sale after a split sets it.

## Conversion

`libs/common/src/security/split-conversion.ts` holds the conversion functions and the amount rounding (`multiplyShares`), `libs/common/src/balance/purchase-quantity.ts` applies them to purchase quantities (the batch uses both), the api's `security/stock-split.ts` formats converted shares and `balance/purchase-basis.ts` converts purchase prices.

- Quantity on date D = `amount` × ∏(`ratioTo` / `ratioFrom`) over splits with `basisDate < effectiveDate <= D`; for D before `basisDate` the splits in between are undone. The effective date itself is after the split.
- Price per share moves the other way, so quantity × price stays the same.
- Without a split in between the stored value is returned untouched.
- Products are rounded to 6 decimals only when a converted factor has more than 6 (`multiplyShares`/`settle`), so 3.333… × 3,000 is 10,000 and not 9,999.
- `formatShares` (6 decimals, half up) makes response and stored strings. `KRW` stays an integer unless a split made it fractional.
- The cost is always computed from the stored amount × price (`purchaseCost`), never from a converted, rounded price.

| Endpoint | Quantity is as of |
|---|---|
| `GET /balance` | the date of the latest close used (the day before on a split morning until the new bar arrives) |
| `GET /balance/returns` | start value: the start close's date; end value: the end close's date |
| realized profit (`/balance/returns`, `/balance/monthly`) | the sale date (the close's date for an estimated price); the period's start close as above |
| `GET /balance/monthly` | the date of the close used for that month |
| `GET /balance/dividends`, tax reserve financial income | the ex-dividend date (record date when missing) |
| `GET /balance/dividend-metrics` | the close's date (today without a price); past per-share dividends are converted to the same date |
| `GET /balance/dividend-forecast` | paid and announced dividends: the ex-dividend date; estimated ones: today |
| `GET /balance/purchases` `adjustedAmount`/`adjustedPrice` | today; the sale date for sold rows |

A dividend whose ex-date is the split date is taken as per new share: that day already trades at the split price, and the ex-dividend drop comes off that price.

`StockSplitReader.findBySecurityIds` (`security/stock-split.reader.ts`) reads the splits of all securities of a request in one query. Read them after `SecurityRefresher.refresh`.

## Selling after a split

The entered quantity is in shares as of `saleDate`. When a split lies between a row's basis date and `saleDate`, `PurchaseWriter` first restates the row in place (`restatePurchase`: converted `amount`/`price`, `basisDate = saleDate`), then splits or sells it as usual. Without one nothing changes and `basisDate` stays null.

- Rows only merge into a sold row with the same `basisDate`.
- `salePrice` is per share as of `saleDate`. An estimated one comes from a close of an earlier date when `saleDate` has no bar, so it is converted from that close's date.
- A restated row is rounded to 6 decimals, so the sale allows 0.000001 share per restated row: selling the broker's full quantity always closes the position.
- `purchaseCost` rounds that error away. With a ratio that does not divide evenly, partial sales can still move the total cost by less than 1 won.

## Collection

- `USD`: `UsStockSplitFetcher` in the batch's `us-daily-prices` job (all tickers, last 2 years + announced).
- `KRW`: `StockSplitFetcher` through `SecurityRefresher` or the batch job `domestic-dividends` (`SearchType.SPLIT`, once a day per security, see `securities.md`).
- Both save through `StockSplitWriter.saveCollected`: `MANUAL` rows are never overwritten, and upcoming rows (today or later) of the same source missing from the new list are deleted, because a postponed split would otherwise be applied on both dates. Past rows are never deleted.
- Admins add, override or neutralise splits with `/admin/stock-splits` (see `admin.md`).

## Limits

- US reverse splits usually change the ISIN. The old and the new security are not linked, so such a position must be re-registered by hand.
- `GET /balance` does not refresh, so a domestic split is first applied after some other API refreshed that security (`/balance/returns`, `/balance/dividends`, `/daily-securities` …). Announced splits are collected up to a year ahead, so this matters only right after deploying.
- Must be registered by an admin: US splits older than 2 years, ETF splits, bonus issues (무상증자), and domestic splits of a security that has not been refreshed yet.
- A manual row on a different date than the later collected one is applied twice; delete the manual one.
- Rows a user already entered in post-split shares with a pre-split purchase date are converted again. Delete and re-register them with the original quantity and price.
- Broker imports: Toss reports a split as `SECURITIES_TRANSFER_IN`, which is imported as a purchase and then counted twice with the split. Check the holdings after importing a security that split.
- US trade dates come from the brokers in Korean or settlement dates, so a trade within a day or two of a US split can land on the wrong side of it.
- Fractional shares paid out in cash at a reverse split are not modelled; the fraction stays held until sold.
- US closes stored before the switch to unadjusted bars need `--run=us-daily-prices-backfill` once (see `batch.md`).
