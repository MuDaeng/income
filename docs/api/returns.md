# Period returns and monthly balance

Quantities are converted to shares as of the date of the close they are multiplied by, separately for the start and the end value; the cost never changes with a split (see `stock-splits.md`).

Shared helpers: `balance/holding.ts` `isHeldOn(purchase, date)` (`purchaseDate <= date` and unsold or `saleDate > date`), `balance/return-rate.ts` (`returnRate`, `percentOf`, `realReturn`, `dividendFundedShares`; `returnRate` is shared with `BalanceService`), `balance/money.ts` `sumDecimals`, `security/price-date.ts` `priceLookupDate`.

## `GET /balance/returns?from&to&accountId`

JWT. `PeriodReturnService`, `balance/restapi/period-return.*`.

### Dates

- Both optional. Omitted `from` = the whole history, so every purchase row uses its cost as `baseAmount` and dividends count from the beginning. Omitted `to` = today (Asia/Seoul).
- The response `from` is null when omitted; `to` is always the valuation date used.

### Positions and dividends

- Values the positions held on `to` (`purchaseDate <= to`, `saleDate` null or `> to`) at the latest closing price on or before `to`. Sale prices aren't stored, so sold positions only count through their dividends.
- Adds dividends from `DividendHistoryCalculator` for the same `from`/`to`.
- Securities = held on `to` ∪ paid a dividend in the period.
- USD cost in KRW uses each purchase's own rate (the stored purchase exchange rate, else the latest USD rate on or before `purchaseDate`, so FX gains are in the KRW return). USD evaluation uses the latest rate on or before `to`.

### Profit is a period return against `baseAmount`, not the cost

Per purchase row:

- `purchaseDate < from` → base = the latest close on or before the day before `from` (`startValuationDate` = `from − 1`) × quantity (USD × the latest rate on or before `from − 1`, top-level `startExchangeRate`). So the period includes `from` itself: both its price move and the rows bought that day. Falls back to the cost when that close is missing or older than `purchaseDate` (or there is no USD start rate).
- `purchaseDate >= from` (bought on `from` or later) → base = the cost.

Fields:

- `purchaseAmount` (real cost) stays in the response.
- `profit`/`returnRate` and the after-tax ones use `baseAmount`. Evaluation items: `krwBaseAmount`/`usdBaseAmount`, plus `startClosingPrice`/`startPriceDate` when a start close was used.
- The base is also split by purchase date, in evaluation items/total and total items/total:
  - `krwHeldBaseAmount`/`heldBaseAmount` (기존 보유분 = rows bought before `from`, valued at the start close or their cost when it fell back; 0 without `from`).
  - `krwBoughtBaseAmount`/`boughtBaseAmount` (기간 중 매수분 = cost of rows bought on or after `from`).
  - held = base − bought, so the two add up exactly.

Example: 1 share bought at 40,000, close 190,000 on 11-22 and 140,000 on 11-23.

- `from=11-23&to=11-23` → −50,000 (base = the 11-22 close).
- One more share bought at 170,000 on 11-23 → −80,000.
- Whole history → +100,000.

### Close lookup dates

From `priceLookupDate(currency, date)` (`security/price-date.ts`, shared with `/balance/monthly` and `/balance/dividend-metrics`):

- KRW closes are looked up only up to `krwPriceDate()`, so before 15:30 KST a `to` of today uses the previous close.
- USD closes are looked up one day earlier (end: `to − 1`). Bars are stored by US trading date, and US day D closes on the morning of D+1 KST, so on Korean date X the latest closed US day is X − 1. `from`=`to`=today → last night's US session; before that bar is collected it is 0, like KRW before 15:30.
- USD start: Korean date X's US day is the latest US session closed by X (the latest bar on or before X − 1), so the start close is the bar before that session (`usdStartLookupDate`, `security/price-date.ts`). On a weekday this is the latest close on or before `from − 2`. After a weekend or a confirmed US holiday (every gap day is a weekend, or the security already has a later bar) it moves back one more session, so Saturday, Sunday and Monday each show Friday's move (`from`=`to`=Mon → start Thu close, end Fri close). A weekday gap with no later bar is treated as not yet collected and not moved back (0 until the bar arrives).

### After tax

After-tax values sit next to the pre-tax ones: dividend items/total `afterTaxUsdAmount`/`afterTaxKrwAmount`; total items/total `afterTaxDividendAmount`, `afterTaxPrincipalAmount`, `afterTaxProfit`, `afterTaxReturnRate`. `/balance/monthly` and `/balance/dividend-metrics` stay pre-tax.

## Real return (`total` of `/balance/returns`, `/balance/monthly`)

The user reinvests every dividend. Reinvested buys are ordinary `PurchaseDateBalance` rows, so `baseAmount`/`purchaseAmount` = real principal + dividends, and the evaluation already holds the reinvested shares.

- There is no "evaluation + dividends" total. `totalAmount`/`afterTaxTotalAmount` were removed because they counted dividends twice as assets.
- `realReturn(base, evaluation, dividend)` (`balance/return-rate.ts`) gives:
  - `principalAmount` (real principal = base − dividends),
  - `profit` (real profit = (evaluation − base) + dividends = evaluation − real principal),
  - `returnRate` (profit / real principal, `percentOf`, null when the real principal ≤ 0, e.g. a security sold with only dividends left).
- `/balance/returns` uses it per security and for the total, pre-tax (`dividendAmount`) and after-tax (`afterTaxDividendAmount` → `afterTax*`).
- `/balance/monthly` uses it per security and per month total with the cumulative pre-tax `dividendAmount`.
- Per security the principal is only approximate when a dividend was reinvested in another security; the portfolio total is right.
- The `evaluation` section (`profit` = evaluation − base, `returnRate` against base) is unchanged.

## Cumulative split of the cost (`/balance/returns` total items/total)

- `cumulativeAfterTaxDividendAmount` = after-tax dividends paid from the first purchase to `to` (independent of `from`).
- `cumulativePrincipalAmount` = `purchaseAmount` − that.
- `cumulativeDividendShare`/`cumulativePrincipalShare` = each as % of `purchaseAmount` (`dividendFundedShares` in `balance/return-rate.ts`, `percentOf`, null when the cost is 0, each truncated so they may sum to 99.99).
- `PeriodReturnService` therefore calls `DividendHistoryCalculator.calculate` once with `{ to, accountId }` (no `from`) and keeps only `paymentDate >= from` for the period dividends.
- The total sums the listed securities (held on `to` ∪ paid in the period), so dividends of securities sold out before `from` are not in it.
- The frontend shows these (always after-tax) next to 원금 in the total card and in the 종합 tab; profit/return rate stay period values.

## `GET /balance/monthly?from&to&accountId`

JWT. `MonthlyBalanceService`, `balance/restapi/monthly-balance.*`.

- `from`/`to` are `YYYY-MM`, required, `to` at most the current month, at most 120 months. This is the one exception to the date-range policy.
- Returns, oldest month first, each month's `total` and per-security `items` of `purchaseAmount`, `evaluationAmount`, `dividendAmount`, `principalAmount`, `profit` and `returnRate` (real return, above), all KRW.
- Valuation date = the month's last day, or today (Asia/Seoul) for the current month.
- Held positions, KRW cost (stored purchase rate, else the rate on or before `purchaseDate`) and evaluation (latest close and USD rate on or before the date; USD closes on or before the date − 1, the last US trading day closed by then; missing → 404) follow `/balance/returns`.
- `dividendAmount` is cumulative from the beginning: every dividend paid on or before the date, including before `from`, from one `DividendHistoryCalculator.calculate(user, { to: lastDate })` call (which also does the online refresh). `krwAmount` null is left out.
- Items = held on the date ∪ any dividend paid by then, so a sold security stays with quantity 0 and its dividends.
- Prices and rates are loaded once up to the last date and looked up in memory (binary search, `lastIndexOnOrBefore`), not queried per month.
