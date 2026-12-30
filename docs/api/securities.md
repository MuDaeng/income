# Securities, daily prices and security dividends

Feature folder `apps/api/src/security/` (`SecurityModule`). `DailySecurity` and `DailyExchangeRate` live in `libs/common/src/security/`, so their controllers/services (`daily-security.*`, `exchange-rate.*`) sit flat in `security/`.

`SecurityModule` exports only implementation-layer classes: `SecurityRefresher`, `DailyPriceReader` and `TradingDayReader` (through `TradingDayModule`), `ExchangeRateReader`, `SecurityReader` (`findByIds`, `findSupportedByIds` = KRW·USD only, ISIN order), `StockSplitReader`, `TaxFreeDividendReader` and `HighDividendCompanyReader` (`findSecurityIds(year)`).

## Security lookup

Lookup is split into two public (no JWT) routes, because a name can equal another security's symbol (e.g. `SK`).

### `GET /securities?keyword`

`SecurityService.searchSecurities`:

- Finds securities by exact `symbol`, then exact `name`, then partial `name` (`Like`, with `%`/`_`/`\` escaped). Never by ISIN.
- Capped at 20 results, each with its latest stored closing price (null if none).

### `GET /daily-securities?securityId&from&to`

`DailySecurityService.getDailyPrices`:

- Refreshes that security online (`SecurityRefresher.refresh`), then reads the daily bars for that exact ISIN (none → 404).
- `from`/`to` are optional and inclusive (date-range policy in `CLAUDE.md`). An omitted `to` is unbounded in the query; the response `to` is today.
- Prices are truncated by the security's currency and are the prices actually traded (not split-adjusted).
- `splits` = `[{ effectiveDate, ratioFrom, ratioTo }]`, every split in effect by today, oldest first, whatever `from`/`to` are. To adjust a price of date D to today's shares, multiply by `ratioFrom ÷ ratioTo` for each split with `effectiveDate > D`.
- Throttled with `PRICE_THROTTLE` (see `rate-limit.md`).

## `GET /dividends?securityId`

`DividendController` / `DividendService.getMonthlyDividends` (public, no JWT):

- `securityId` = ISIN, exact match. Unknown security → 404.
- Refreshes the security online first (`SecurityRefresher.refresh`; once a day per security, a failure still answers from stored data).
- Sums the per-share cash dividends (`MONEY`) by payment month (`paymentDate`), oldest month first: `{ security: { id, symbol, name, currency }, months: [{ month, amount, adjustedAmount, count }] }`.
- `amount` is what was paid per share then; `adjustedAmount` is the same in today's shares (each row converted from its ex-dividend date, see `stock-splits.md`), for comparing months across a split.
- Each row is truncated by currency before summing (same rule as the other dividend sums). `count` = payment dates, so dividends split over one day count once.
- Throttled with `PRICE_THROTTLE` (see `rate-limit.md`).

## `DividendFetcher` (KRW dividends)

`DividendFetcher.fetchAndSave(security, from, to)` (`libs/common/src/security/dividend.fetcher.ts`, `KRW` only; other currencies return 0) reads the KIS KSD dividend schedule (see `external-clients.md`) and hands the rows to `DividendWriter`, which stores them in `Dividend` (below):

- Cash → `MONEY`; KIS stock dividends → `STOCK` (rate in %).
- Rows without a payment date are not stored, since it is part of the PK.
- `USD` securities use Massive dividends from the batch (`UsDividendFetcher`, see `external-clients.md`).

## Ex-dividend date

`Dividend.exDividendDate` is nullable.

- KIS gives only the record date, so `DividendFetcher` computes the KRW ex-dividend date with `krwExDividendDate(recordDate, calendar)` (`libs/common/src/security/ex-dividend-date.ts`, = `tradingDayBefore(recordDate, 1, …)`).
- Korea settles T+2, so the ex-date is the trading day before the last trading day on or before the record date. Example: record date 2024-12-31, a market holiday → last trading day 12-30 → ex-date 12-27.
- The calendar (see Trading days) covers `from` − 14 days to `to`, loaded once per fetch and only when KIS returned rows.
- The refresh re-fetches the last year and all future dividends every day and upserts, so an ex-date stored before a holiday was known is corrected by the next refresh after it is. For held securities that is the next `domestic-dividends` run (the same morning unless a query API already refreshed the security that day).
- Rows saved before the column existed stay null until re-fetched. To backfill, run `UPDATE security_search SET fromDate = NULL WHERE type = 'INCOME';` once: each security then re-fetches its full range on its next refresh. USD only goes back 2 years, so older USD rows stay null.
- For USD (Massive) see `external-clients.md`.

### Dividends paid on the same day

The `Dividend` PK is `(id, paymentDate, type, noticeDate, sequence)`, because one security can pay several dividends on one date (358 security-dates in 2 years of US data, checked 2026-12-30):

- Cash and stock dividends of a Korean company (`type`).
- Several record dates paid together, e.g. nine VIV dividends on 2026-04-21 (`noticeDate`).
- A regular dividend with a special or variable one, e.g. PGR, VNOM (`sequence`, from 1). `UsDividendFetcher` numbers them regular first, then by amount, so every fetch gives the same numbers. KIS rows are always 1.
- Massive sometimes sends one dividend twice under two ids. Rows equal in dates, amount and `distribution_type` are stored once. A different `distribution_type` is kept even with the same amount (FCX pays a regular 0.075 and a variable 0.075), so a source duplicate that also differs in type (STRK 2025-03-31) is counted twice.
- Sums and notifications add every row. Code that counts payments or compares one payment with another first merges a day into one with `mergeSamePaymentDate` (`security/dividend-cycle.ts`: forecast, `DIVIDEND_CUT`) or counts dates (metrics, `GET /dividends`).

### `DividendWriter` (changed dates)

`DividendWriter.saveCollected(dividends, period)` (`libs/common/src/security/dividend.writer.ts`) stores the KIS and the Massive dividends. The payment and record dates are part of the PK, so a source changing one would leave the old row next to the new one and count the dividend twice in every sum and notification. In one transaction (`@Transactional()` is on this Writer because its callers are refreshers and batch fetchers, not a service), before the upsert:

- The same dividend = same security, `type` and record date (`noticeDate`). The ex-date is not compared, because it changes when a holiday becomes known.
- A stored row is old when its key is not in the response while the response has the same dividend on another date. It is moved there (same amount first, then the nearest date) with `update`, so `createdAt` stays and it does not count as a new announcement (`DIVIDEND_CUT`). When no free place is left (duplicates made before this rule, or the source withdrew one of the dividends), the old row is deleted.
- When the record date itself is not in the response but a new dividend with the same payment date is, the record date was corrected: the row is moved to it.
- Several payments for one record date (Petrobras, Vale) stay, as they are all in the response.
- Nothing is removed when the response is empty or failed, for rows outside the asked period (KIS: record date, Massive: ex-date), or when the response has the same dividend without a payment date. Both clients answer 502 instead of a partial list when their page limit is passed.
- Limits: KIS is asked for the last year of record dates, Massive for ex-dates from 60 days ago, so a duplicate older than that stays. `--run=us-dividends-backfill` covers 2 years for the US; for `KRW` clear `SecuritySearch.fromDate` of the security (type `income`) so everything from 2000 is fetched again. A record date that changes together with the payment date is a different dividend here.

## Trading days

One reader and one helper file decide which days are trading days, for the KRW ex-dividend date, the last day to buy (`notifications.md`), the overseas settlement date (`capital-gains.md`), the Toss trade date (`broker-import.md`) and the US holidays the price job skips (`batch.md`):

- `TradingDayReader.findCalendar(market, from, to)` (`TradingDayModule`) returns `{ tradingDays, holidays }`. `tradingDays` are the dates of the stored prices of one security that is never halted (Samsung Electronics for `KR`, Apple for `US`; read through the PK). `holidays` are the `MarketHoliday` rows, filled daily by the batch job `market-holidays` (`batch.md`).
- `libs/common/src/security/trading-day.ts` counts with them (`tradingDayBefore`, `usdSettlementDate`). Past dates follow the prices. Dates the prices do not cover (future ones, or before price collection began) skip weekends and stored holidays; without stored holidays only weekends.
- KR holidays are known 24 days ahead, so an ex-date further away may still ignore one until then.
- `usdStartLookupDate` (`apps/api/src/security/price-date.ts`, start price of `/balance/returns`) does not use it on purpose. It looks at the bars of the security itself: a weekday without a bar counts as closed only when that security has a later bar, so a halted or not yet collected security keeps its 0 change until the bar arrives. The market's calendar (Apple) would give another start price there.

## Online refresh: `SecurityRefresher`

`SecurityRefresher.refresh(security)` (`security/security.refresher.ts`) is how query APIs get fresh data. Call it instead of the clients or `DividendFetcher`/`DailyPriceFetcher` directly, and reuse it for future security lookup APIs instead of calling `KisClient` directly.

`SecuritySearch` has a composite PK (`id`, `type`: `SearchType.INCOME` = dividends, `SearchType.PRICE` = daily prices, `SearchType.SPLIT` = stock splits), each row with its own `lastSearchDate`.

Dividends and splits are refreshed by `DomesticDividendRefresher` and the record is written by `SecuritySearchWriter` (both in `libs/common/src/security/`, `DomesticDividendModule`), shared with the batch job `domestic-dividends` (see `batch.md`): the first of the two on a day fetches, the other skips. `PRICE` stays in the api.

### Dividends (`INCOME`), at most once a day

- A row whose `lastSearchDate` is today (Asia/Seoul) is skipped.
- Otherwise dividends are fetched from the start date → 1 year ahead (start = `KRW_DIVIDEND_START` `2000-01-01`, as far back as the KIS dividend schedule goes).
- Incremental: the row also stores `fromDate`, the start of the range already loaded.
  - When `fromDate` is on or before the start date, only `lastSearchDate − 1 year` onward is fetched (never before the start date) and `fromDate` is kept.
  - Otherwise (no row, `fromDate` null from before the column existed, or later than the start) the full range is fetched and `fromDate` = start.
  - Moving the start date earlier therefore re-fetches the full range once per security.

### Splits (`SPLIT`, `KRW` only), at most once a day

Same range rules as dividends (first time from `2000-01-01`, then `lastSearchDate − 1 year` → 1 year ahead), with its own row, so a failure of one does not affect the other. `StockSplitFetcher` (`libs/common/src/security/stock-split.fetcher.ts`) reads the KIS face value schedule and saves rows that have a listing date (`list_dt`) and non-zero face values. After this was added, each `KRW` security makes one extra KIS call on its first refresh of the day.

### Prices (`PRICE`, `KRW` and `USD`), one day

The bulk comes from the batch's `domestic-daily-prices` / `us-daily-prices` jobs; the refresher only tops up one day from KIS.

- `USD` target date = `usdPriceDate()` (`apps/api/src/security/price-date.ts`): the last US trading date that has closed. Today in America/New_York from 16:30 ET (`USD_MARKET_CLOSE`, close + 30 min), else yesterday there (≈ 06:30 KST, 05:30 in US summer time). Massive only serves it after the 14:30 KST batch, so this fills the morning gap that `priceLookupDate`'s `date − 1` would otherwise hit; the batch later upserts the same bar.
- `KRW` target date = `krwPriceDate()` (`apps/api/src/security/price-date.ts`): yesterday before 15:30 KST (`KRW_MARKET_CLOSE`, today's bar isn't final yet), today from 15:30.
- If the `PRICE` row's `lastSearchDate` is already that date, skip. Else if `DailyPriceReader.findOn(id, date)` finds a stored bar, no call. Else `DailyPriceFetcher.fetchAndSave(security, date)` (`security/daily-price.fetcher.ts`, KIS `getDailyPrices` by `symbol`, `truncateByCurrency(KRW)`; a holiday saves nothing).
- On success the row is upserted with `lastSearchDate` = that date (`fromDate` untouched), so a holiday isn't asked again the same day.

### Other rules

- `USD` dividends and splits are never fetched online. The batch's `us-daily-prices` job loads every US ticker's prices, dividends and splits daily, so a `USD` refresh only does the `PRICE` top-up (old `USD` `INCOME` rows are left unused).
- Other currencies are ignored.
- Each kind's row is upserted (`['id', 'type']`) only when that kind succeeds. A failure is logged and not thrown, so the caller answers from stored data and the next call retries just that kind.
- Concurrent refreshes of the same security share one in-flight promise (`inFlight` map, keyed by ISIN, removed when it settles). The `lastSearchDate` row is only written after the external call; without this, a page firing several query APIs at once called Massive once per request and hit 429.
- KIS issues at most one token per minute (`EGW00133`).

### Callers

- `GET /daily-securities`, `GET /dividends`.
- `GET /balance/dividends`: each held security, sequentially, skipping ones fully sold over a year ago. KIS rate limits can make a first call of the day slow with many KRW securities. `/balance/returns` and `/balance/monthly` get it through `DividendHistoryCalculator`.
- `GET /balance/dividend-metrics`: each held security, sequentially.
- `BalanceService.registerBalance`: only after the `saveBalance` transaction has committed, so a failed registration never calls external APIs.

## Price lookup dates

`security/price-date.ts` has `priceLookupDate(currency, date)` and the market-close dates `krwPriceDate`/`usdPriceDate` (`KRW_MARKET_CLOSE`/`USD_MARKET_CLOSE`): the last close date to look up — USD date − 1, KRW capped at `krwPriceDate()`. Used by `/balance/returns`, `/balance/monthly` and `/balance/dividend-metrics` (see `returns.md`).
