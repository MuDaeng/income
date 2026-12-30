# Dividend history, metrics, forecast and goal

## `GET /balance/dividends?from&to&accountId`

JWT. `DividendHistoryService.getDividendHistory` → `DividendHistoryCalculator.calculate` (`balance/dividend-history.calculator.ts`, `balance/restapi/dividend-history.*`).

### Refresh

First refreshes each security the user has held (`SecurityRefresher.refresh`), except securities fully sold (every row in scope has a `saleDate`) whose last `saleDate` is more than `REFRESH_AFTER_SALE_YEARS` (1 year) before today (`needsRefresh`, `libs/common/src/balance/needs-refresh.ts`, also used by the batch). Those only use stored data. The year covers dividends announced/paid after a sale on or after the ex-date. Then reads stored `Dividend` rows.

### Rules

- Cash dividends (`MONEY`) only.
- `from`/`to` filter `paymentDate` (inclusive; omitted = unbounded, so announced future payments are read too). Months group by payment month.
- Only items paid by today (Asia/Seoul, `todayInSeoul`) go into `months`/`total`. Items with `paymentDate` after today come back separately in `scheduled` (`{ total, items }`, same summary/item shape). `/balance/returns` and `/balance/monthly` read `months` only, so they never count unpaid dividends.
- Quantity = sum of the user's `PurchaseDateBalance` rows (sold ones included) entitled to the dividend (`isEntitled`):
  - With an `exDividendDate`: `purchaseDate < exDividendDate` and (`saleDate` null or `>= exDividendDate`), i.e. bought by the day before the ex-date and sold on or after it.
  - Rows without one (saved before the column) fall back to `purchaseDate <= noticeDate` and (`saleDate` null or `> noticeDate`).
- Splits: the quantity is converted to shares as of the ex-dividend date (record date when missing), the basis of the per-share amount (see `stock-splits.md`).
- Rows with quantity 0 are dropped. Each item carries `noticeDate` and `exDividendDate` (nullable).
- Amount = per-share × quantity, `truncateByCurrency`.
- USD minimum payment: brokers pay per account and never less than a cent. So the entitled quantity of each account whose own pre-tax amount (per-share × that account's quantity, truncated) is below `MIN_USD_DIVIDEND` (0.01 dollar) is removed first (`dividendPayout` in `libs/common/src/balance/dividend-payout.ts`, shared with the forecast).
  - The item's quantity/amount/tax cover only the paying accounts.
  - An item with nothing left is dropped (even if the accounts together reach a cent), out of `months`, `total` and `scheduled`, so `/balance/returns` and `/balance/monthly` leave it out as well. `/balance/dividend-metrics` is per share and unaffected.
- USD converts with the latest USD `closingRate` on or before `paymentDate`. Without one, `krwAmount` is null and left out of the sums.
- Monthly/total sums add the truncated per-row values.

### After tax

- Every item also has `taxAmount`, `afterTaxAmount` (security currency), `afterTaxUsdAmount` (null for KRW) and `afterTaxKrwAmount` (USD × the same payment-date rate, null without one).
- Every summary has `afterTaxKrwAmount`/`afterTaxUsdAmount`/`afterTaxUsdKrwAmount`/`afterTaxTotalKrwAmount`.
- Tax = per-share × the entitled quantity held in taxed accounts × the rate, truncated by currency (`libs/common/src/balance/dividend-tax.ts`, which also holds `isTaxFree` for the tax-free ranges below).
- Only `NORMAL` accounts are taxed: KRW 15.4%, USD 15% US withholding. ISA·IRP·PS pay nothing on receipt, so after tax = pre-tax.
- Not modelled: ISA maturity / pension withdrawal taxes and the 10-won truncation of Korean withholding.
- The calculator reads the account types with `AccountReader.findByUser`.

### Tax-free dividends (자본준비금 감액배당)

- A dividend whose record date (`noticeDate`, not `paymentDate`) falls in a range an admin registered in `TaxFreeDividend` is taxed 0 in every account (`taxFree: true` on the item, after tax = pre-tax), so the `/balance/returns` after-tax fields follow.
- Record date, because companies announce them by fiscal period, e.g. "from the FY2025 year-end dividend", whose record date is 12-31 but payment is the next April.
- `TaxFreeDividend`: `libs/common/src/security/tax-free-dividend.entity.ts`, table `tax_free_dividend`, PK `id` = ISIN + `fromDate`, `toDate` nullable = open-ended, both inclusive, `memo`. Managed through the admin API (see `admin.md`).
- The calculator reads the ranges once per call with `TaxFreeDividendReader.findBySecurityIds` (`libs/common/src/security/tax-free-dividend.reader.ts`, provided and exported by `SecurityModule`).
- Whole dividends only. Partial capital-reserve payouts and the 2026 rule taxing large shareholders above book value are not modelled.
- No external API marks them, so they are set by hand. Checked 2026-11:
  - KIS 배당일정 `divi_kind` is only 결산/중간/분기, and `high_divi_gb` = 고배당기업 for 2026 분리과세 (set for Samsung too).
  - 금융위원회 주식배당정보 `getDiviInfo_V2` gives `stckDvdnRcd=02 현금배당` for both taxed and tax-free 우리금융 dividends.
  - 예탁결제원 StockSvc and DART `alotMatter` have no such field.

### `calculate(authUser, input, purchases?)`

`/balance/returns` and `/balance/monthly` pass the unfiltered `PurchaseReader.findByUser(userId, accountId)` result they already read (same `accountId` as `input`), so purchases are queried once per request. Without it (`/balance/dividends`) the calculator queries them itself.

The fourth argument `refresh` (default true) skips the `SecurityRefresher` step when false; the tax reserve financial-income sum uses it to read only stored data (see `tax-reserve.md`).

Other services that need dividend history use `DividendHistoryCalculator`, not `DividendHistoryService` (a service does not inject another service).

## `GET /balance/dividend-metrics?accountId`

JWT. `DividendMetricsService`, `balance/restapi/dividend-metrics.*`. Returns pre-tax dividend metrics for the positions held today (unsold rows, account filter like the others).

It refreshes each held security first (`SecurityRefresher`, sequential) and reads the last 24 months of `MONEY` dividends in one query.

### Per security (ISIN order, with `symbol`)

Quantity and past per-share dividends are converted to shares as of the close's date (today without a price), so a split changes neither the growth rate nor the yields (see `stock-splits.md`).

- `trailingPerShare`/`paymentCount` = cash dividends per share paid in (today − 1 year, today]. Counts are payment dates: dividends split over one day count once.
- `previousPerShare` = the 12 months before that, with `previousPaymentCount`.
- `growthRate` = trailing / previous − 1 (null when previous is 0), with `growthBasis`:
  - `TOTAL` normally.
  - `PER_PAYMENT` = per-payment averages (trailing / paymentCount ÷ previous / previousPaymentCount − 1). `KRW` securities only, when the previous window has fewer payments than the trailing one and the security has no `MONEY` dividend paid on or before `previousFrom` (`dividendRepository.existsBy`, only queried in that case), i.e. listed inside the previous window, whose partial year would inflate the sum ratio (e.g. 7 vs 12 monthly payments → +83% instead of +6.79%).
  - `USD` always uses `TOTAL`: its dividends are only stored for 2 years, so the listing date is unknown, and an old US security that switched from quarterly to monthly payments would show a large false drop per payment. With equal counts both methods agree.
- `annualDividend` = trailing × quantity (security currency) and `krwAnnualDividend` (USD × the latest rate on or before today; missing rate → 404).
- `krwPurchaseAmount` (USD at each purchase's own rate, as in `/balance/returns`).
- Latest `closingPrice`/`priceDate`/`krwEvaluationAmount` (null without a price). Close lookup uses `priceLookupDate` (see `returns.md`).
- `yieldOnCost` = KRW annual dividend / KRW cost.
- `currentYield` = trailing per share / latest close.

### Total

`total` sums the truncated items. Its `currentYield` uses only securities with a price.

Percentages use `percentOf` (`balance/return-rate.ts`, 2 decimals `ROUND_DOWN`, null when the base is 0).

## `GET /balance/dividend-forecast?accountId`

JWT. `DividendForecastService` combines `DividendHistoryCalculator` (paid up to today) with `DividendForecastCalculator` (`balance/dividend-forecast.calculator.ts`, from tomorrow), which uses `projectDividends` (`balance/dividend-projection.ts`, a pure function). Dividends of 12 calendar months from this month, before and after tax.

### Period and months

- The period is the 1st of this month (Asia/Seoul) to the last day of the month 11 months later (`fromDate`/`toDate`). `months` always has these 12 months (`from`/`to`, 'YYYY-MM'), each with only its own payments.
- Each item has a `type`: `PAID` (this month up to and including today), `CONFIRMED` (announced, from tomorrow) or `ESTIMATED` (from tomorrow). Today is the boundary of `/balance/dividends` too, so no dividend is counted twice.
- `krwAmount` = `paidKrwAmount` + `confirmedKrwAmount` + `estimatedKrwAmount`; `afterTaxKrwAmount` covers all three.
- `afterTaxMonthlyAverage` = after-tax total ÷ 12, truncated. The frontend divides it by the goal.

### Paid items

The `months` items of `DividendHistoryCalculator.calculate` for this month up to today, so the amounts equal `/balance/dividends` (payment-date rate for USD). Securities sold since then are included, because the money was received.

### Confirmed items

Announced cash dividends paid from tomorrow, with the same entitlement, tax, tax-free and minimum-payment rules as `/balance/dividends` (`entitledShares`, `dividendPayout`). So a past ex-date uses the shares held then, a future one the shares held now. A dividend without a payment date is not stored, so it is estimated until the date is set.

### Estimated items

Only for securities held now, only for payments not announced yet. Amounts are converted to today's share count first.

- Payments per year, from the payment dates of the last 3 years (`countPerYear`):
  1. The last three gaps agree on one cycle (yearly, half-yearly, every 4 months, quarterly, every 2 months, monthly, weekly): that cycle.
  2. Else the number of payments after the one made about a year before the last (±45 days). Uneven schedules such as April/May/August/November work this way.
  3. Else (less than a year of history) the cycle nearest to the average gap.
- Number of estimates = payments per year − regular payments on record since the 1st of this month (paid or announced), so the period holds 12 payments of a monthly payer and 4 of a quarterly one on any day of the month. When payment dates drift across a month end, a month can hold two and the next none; the total stays the same.
- Date = last year's date of the same payment. When the last payment is more than 15 days off its counterpart a year earlier (the payment months changed), or there is less than a year of history: the last payment date plus the cycle, keeping month-end days.
- Amount per share:
  - Monthly or more often, or less than a year of history: the median of the last 5 payments. Monthly ETF distributions vary every month; repeating the last one swings the yearly total, and last year's amounts miss a changed payout level. The median ignores one outlier and follows a new level after three payments.
  - Otherwise last year's amount for the same payment, because year-end dividends are often much larger than interim ones. If the last year only stayed level or moved in one direction it is a raise or a cut, not a seasonal pattern, so the latest amount is used.
- An expected payment that is late and not announced counts as paid tomorrow for up to half a cycle (at most 45 days); later than that it is taken as skipped.
- A count that is no cycle (5, 7… a year) repeats last year's payments one year later.
- Quantity = shares held now that were bought before the expected ex-date (the source payment's distance between ex-date and payment). It matters for year-end record dates paid the next April.
- Special dividends (`Dividend.special`) appear when announced but are never repeated and never replace a regular payment. Only Massive marks them (`distribution_type` `special` or `supplemental`); KIS has no such field, so a KRW special dividend is treated as a regular one. Rows stored before the column existed are `false` until `--run=us-dividends-backfill` runs.
- `excludedSecurities` lists held securities without an estimate: `UNKNOWN_CYCLE` (one payment on record) or `PAYMENT_STOPPED` (no payment for more than two cycles). Their announced dividends are still included. A security with no dividend on record is not listed.

### Other rules

- USD converts at the latest rate on or before today; without one → 404. Paid items keep their payment-date rate.
- Refresh: `SecurityRefresher` in turn, for held securities and those sold within a year (`needsRefresh`).
- Estimated `paymentDate` is the expected date and `exDividendDate` is null.
- `calculate(authUser, { today, to, accountId }, refresh?)` returns payments after `today` up to any end date within the period, and each item keeps `accounts` (`taxed`, pre-tax `krwAmount` per account). That is for the year-end financial income estimate; the API does not return it. Without a USD rate it returns null amounts instead of throwing.

## `GET /dividend-goal`, `PUT /dividend-goal`

JWT. `DividendGoalController` → `DividendGoalService` (`balance/restapi/dividend-goal.*`). Monthly after-tax dividend goal in won.

- Both return `{ monthlyAmount: string | null }`, null when no goal is set (200).
- PUT body `{ monthlyAmount }`: an integer string from 1 to 999,999,999,999, or null to delete the goal. The key is required.
- `DividendGoal` (`libs/common/src/balance/dividend-goal.entity.ts`): PK `userId`, deleted with the user.
