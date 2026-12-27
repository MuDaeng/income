# Dividend history and dividend metrics

## `GET /balance/dividends?from&to&accountId`

JWT. `DividendHistoryService.getDividendHistory` → `DividendHistoryCalculator.calculate` (`balance/dividend-history.calculator.ts`, `balance/restapi/dividend-history.*`).

### Refresh

First refreshes each security the user has held (`SecurityRefresher.refresh`), except securities fully sold (every row in scope has a `saleDate`) whose last `saleDate` is more than `REFRESH_AFTER_SALE_YEARS` (1 year) before today (`needsRefresh` in the calculator). Those only use stored data. The year covers dividends announced/paid after a sale on or after the ex-date. Then reads stored `Dividend` rows.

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
- USD minimum payment: brokers pay per account and never less than a cent. So the entitled quantity of each account whose own pre-tax amount (per-share × that account's quantity, truncated) is below `MIN_USD_DIVIDEND` (0.01 dollar) is removed first (`paidPurchases`).
  - The item's quantity/amount/tax cover only the paying accounts.
  - An item with nothing left is dropped (even if the accounts together reach a cent), out of `months`, `total` and `scheduled`, so `/balance/returns` and `/balance/monthly` leave it out as well. `/balance/dividend-metrics` is per share and unaffected.
- USD converts with the latest USD `closingRate` on or before `paymentDate`. Without one, `krwAmount` is null and left out of the sums.
- Monthly/total sums add the truncated per-row values.

### After tax

- Every item also has `taxAmount`, `afterTaxAmount` (security currency), `afterTaxUsdAmount` (null for KRW) and `afterTaxKrwAmount` (USD × the same payment-date rate, null without one).
- Every summary has `afterTaxKrwAmount`/`afterTaxUsdAmount`/`afterTaxUsdKrwAmount`/`afterTaxTotalKrwAmount`.
- Tax = per-share × the entitled quantity held in taxed accounts × the rate, truncated by currency (`balance/dividend-tax.ts`, which also holds `isTaxFree` for the tax-free ranges below).
- Only `NORMAL` accounts are taxed: KRW 15.4%, USD 15% US withholding. ISA·IRP·PS pay nothing on receipt, so after tax = pre-tax.
- Not modelled: ISA maturity / pension withdrawal taxes and the 10-won truncation of Korean withholding.
- The calculator reads the account types with `AccountReader.findByUser`.

### Tax-free dividends (자본준비금 감액배당)

- A dividend whose record date (`noticeDate`, not `paymentDate`) falls in a range an admin registered in `TaxFreeDividend` is taxed 0 in every account (`taxFree: true` on the item, after tax = pre-tax), so the `/balance/returns` after-tax fields follow.
- Record date, because companies announce them by fiscal period, e.g. "from the FY2025 year-end dividend", whose record date is 12-31 but payment is the next April.
- `TaxFreeDividend`: `libs/common/src/security/tax-free-dividend.entity.ts`, table `tax_free_dividend`, PK `id` = ISIN + `fromDate`, `toDate` nullable = open-ended, both inclusive, `memo`. Managed through the admin API (see `admin.md`).
- The calculator reads the ranges once per call with `TaxFreeDividendReader.findBySecurityIds` (`security/tax-free-dividend.reader.ts`, exported by `SecurityModule`).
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

- `trailingPerShare`/`paymentCount` = cash dividends per share paid in (today − 1 year, today].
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
