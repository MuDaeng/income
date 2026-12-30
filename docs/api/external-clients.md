# External API clients

Each provider has one folder and module in `libs/common/src/client/<name>/` (shared with `batch`), exporting its client and holding its response types in `<name>.types.ts`. Call a provider only through its client.

| Provider | Client | Module | Env |
|---|---|---|---|
| Toss Open API | `client/toss/toss.client.ts` `TossClient` | `TossModule` | `TOSS_CLIENT_ID` / `TOSS_CLIENT_SECRET` |
| Massive REST API | `client/massive/massive.client.ts` `MassiveClient` | `MassiveModule` | `MASSIVE_API_KEY` |
| data.go.kr | `client/data-go-kr/data-go-kr.client.ts` `DataGoKrClient` | `DataGoKrModule` | `DATA_GO_KR_SERVICE_KEY` |
| KIS (한국투자증권) Open API | `client/kis/kis.client.ts` `KisClient` | `KisModule` | `KIS_CLIENT_ID` / `KIS_CLIENT_SECRET` |

## Toss Open API

- Env: `TOSS_CLIENT_ID` / `TOSS_CLIENT_SECRET`. The calling machine's IP must be on Toss's allowed-IP list, otherwise 403.
- Token: `TossClient` caches the access token in memory until shortly before expiry. Toss allows one valid token per client, so issuing a new one revokes the previous token. Do not request a token per call.
- If another process (e.g. a `--run` batch next to the scheduled one) issues a token, a `listStocks` 401 drops the cached token and retries once with a new one.
- `GET /api/v1/stocks/all` is rate-limited to 1 request/second (the import waits between markets).
- Only the batch calls Toss: its `domestic-securities` / `overseas-securities` jobs (or `--run=` either) call `SecurityFetcher.importFromToss(markets)`, which upserts the markets' listings into `Security`:
  - `id` = ISIN, currency from the market, `market` = the Toss market as `SecurityMarket` (`security/security-market.enum.ts`).
  - `Security.market` is nullable: rows saved before the column stay null until the next listing job, and USD securities without a US market get no KIS price top-up.
- The api app has no `POST /securities/import` any more.

## Massive API

- Env: `MASSIVE_API_KEY`, sent as `Authorization: Bearer`.
- `MassiveClient` retries a 429 after `Retry-After` (default 15 s), so a rate-limited plan just runs slower.
- Massive Basic only serves a day's data after midnight US Eastern (13:00/14:00 KST). Earlier requests get 403 "before end of day", thrown as `MassiveDataNotReadyException` (see `batch.md`).

### Exchange rates

`ExchangeRateFetcher.importFromMassive` (`@app/common`, input `{ from?, to? }`, default the last 2 years; the batch's `exchange-rates` job):

- Fetches `C:USDKRW` daily bars and upserts them into `DailyExchangeRate` as `currency = USD` (KRW per USD; `date` = the bar's UTC date).
- Rates keep 6 decimals (`ROUND_DOWN`, `truncateRate`). Do not use `truncateByCurrency` on them: KRW would cut them to integers.
- The Currencies Basic plan only serves 2 years of end-of-day data.

### US daily prices

`UsDailyPriceFetcher.importFromMassive` (`@app/common`, same input; the batch's daily `us-daily-prices` job):

- Calls the Daily Market Summary (`/v2/aggs/grouped/locale/us/market/stocks/{date}`) once per weekday. One call returns every US ticker for that day; holidays return no results. With `skipHolidays` (the daily job) holidays already checked are not asked again (see `batch.md`).
- Upserts the bars into `DailySecurity` for `USD` securities, matched by `Security.symbol`. Toss preferred-share symbols `BAC-P` become Massive `BACpP`; unknown tickers are skipped. The conversion is `toMassiveTicker` in `libs/common/src/client/massive/massive-ticker.ts`.
- Called with `adjusted=false`: bars are the prices actually traded that day, the same basis as KIS and data.go.kr. Splits are applied when valuing (see `stock-splits.md`). The forex bars still use `adjusted=true` (no effect on currencies).
- Prices use `truncateByCurrency(USD)`.

### US dividends

`MassiveClient.getDividends(ticker, fromExDate, toExDate)` reads `/stocks/v1/dividends`:

- Cash dividends, filtered by ex-dividend date, `limit=5000`, follows `next_url`; at most 10 pages per ticker, 200 when `ticker` is null (more → 502, because missing dividends could be taken for moved payment dates).
- `UsDividendFetcher` (batch) calls it with `ticker = null` (one paginated call returns every US ticker's dividends) and keeps only `USD` securities matched by `toMassiveTicker(symbol)` (`usdIdByMassiveTicker`, `security/usd-ticker-map.ts`, shared with `UsDailyPriceFetcher`; unknown tickers are skipped).
- Stored through `DividendWriter` (see `securities.md`), which also moves rows whose payment or record date changed. Several dividends on one payment date are numbered and repeated ones dropped first (same file).
- `cash_amount` is in `currency`. About 45 `USD` securities (Canadian companies, TTE, RACE, LOGI, …) announce in CAD, EUR or CHF, some changing currency over time (TTE, OR). `UsDividendFetcher` converts them with the `C:<currency>USD` close on or before the payment date, the latest one while the payment is ahead (one Massive call per currency and run). So an announced amount moves with the rate until it is paid. It is an estimate: the broker's rate and fees differ. When a rate can't be fetched, those dividends are skipped (`unconverted` in the job result) and the stored rows stay.
- `fromMassiveDividend`: amount `truncateByCurrency(USD)`; `noticeDate` = record date, or the ex-dividend date if missing; `exDividendDate` = Massive's ex-dividend date, or the record date if missing (the US settles T+1, so they are the same day).

### US stock splits

`MassiveClient.getSplits(fromDate)` reads `/stocks/v1/splits` for every ticker: `execution_date.gte`, `limit=5000`, `sort=execution_date.asc`, follows `next_url` (more than 20 pages → 502, because a partial list would delete stored upcoming splits).

- A 3-for-1 split is `split_from` 1, `split_to` 3. `adjustment_type` is `forward_split`, `reverse_split` or `stock_dividend`; all three change the share count and are treated alike.
- The plan serves the last 2 years, plus announced splits. Massive's dividend `cash_amount` is the amount as paid, not split-adjusted.
- `UsStockSplitFetcher` (batch) keeps only `USD` securities matched by `toMassiveTicker(symbol)`.

### Market holidays

`MassiveClient.getUpcomingHolidays()` reads `/v1/marketstatus/upcoming` ([docs](https://massive.com/docs/rest/stocks/market-operations/market-holidays)): no parameters, every plan, future dates only. One row per exchange (`NYSE`, `NASDAQ`) and date, `status` `closed` or `early-close`. On 2026-12-29 it listed all of 2027 (last row 2027-12-24).

## data.go.kr

- Env: `DATA_GO_KR_SERVICE_KEY` (the decoding key), sent as the `serviceKey` query param.
- `getStockPrices` (FSC stock price API `getStockPriceInfo_V2`, domestic listed stocks only) and `getEtfPrices` (FSC securities product price API `GetSecuritiesProductInfoService_V2/getETFPriceInfo_V2`; the stock API has no ETFs) share the query and response shape through `getPricePage`.
- Only `DomesticDailyPriceFetcher` (`@app/common`; batch `domestic-daily-prices`) uses them, for all securities at once (no `isinCd`).
- `endBasDt` is exclusive, so callers pass `to + 1 day`.
- Errors such as an unregistered key come back as `OpenAPI_ServiceResponse` (or XML) instead of `response.header`; the client turns them into 502.
- The key needs a separate 활용신청 for 증권상품시세정보 for ETFs; otherwise the call returns `SERVICE_KEY_IS_NOT_REGISTERED_ERROR`.

## KIS Open API

Base URL `https://openapi.koreainvestment.com:9443`. Env: `KIS_CLIENT_ID` / `KIS_CLIENT_SECRET` (appkey/appsecret).

### Token

- The access token (`POST /oauth2/tokenP`) is stored in `ClientToken` (`clientType = KIS`; `token` is `text` because the JWT is longer than 255 chars) and reused across calls and restarts. Do not issue one per call.
- `KisClient` issues a token only when none is stored, or once when a call returns 401 (KIS may also report an expired token as HTTP 500 with `msg_cd` `EGW00121`/`EGW00123`), saves it, and retries that call once. This is shared by every call through `withToken`.
- KIS issues at most one token per minute (`EGW00133`).
- `ClientToken.updatedAt` changes only when a token is issued and saved, not on every call that reuses it.

### Domestic daily prices

`KisClient.getDailyPrices(symbol, fromYmd, toYmd)` uses 국내주식기간별시세:

- `GET /uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice`, `tr_id` `FHKST03010100`, `FID_COND_MRKT_DIV_CODE=J` for stocks and ETFs, `FID_PERIOD_DIV_CODE=D`, `FID_ORG_ADJ_PRC=1` = unadjusted (matching data.go.kr); max 100 rows.
- A day without prices comes back as one empty object in `output2`, which the client drops.

### US daily prices

`KisClient.getOverseasDailyPrices(exchange, symbol, baseYmd)` uses 해외주식 기간별시세:

- `GET /uapi/overseas-price/v1/quotations/dailyprice`, `tr_id` `HHDFS76240000`, `GUBN=0` daily, `MODP=0` = unadjusted (like the Massive bars, `adjusted=false`).
- Returns up to 100 bars from `BYMD` backwards, newest first, prices like `'358.5400'`. Verified 2026-11 with the production key.
- `EXCD` is the exchange: `DailyPriceFetcher` maps `Security.market` `NASDAQ`→`NAS`, `NYSE`→`NYS`, `AMEX`→`AMS` (others/null → no call). A wrong exchange or unknown ticker returns an empty `output2`, not an error.
- Class shares use a slash (`BRK.B` → `BRK/B`, `toKisOverseasSymbol`). The market → `EXCD` map is `toKisOverseasExchange`. Both are in `libs/common/src/client/kis/kis-symbol.ts`, like `massive-ticker.ts`.
- Toss preferred symbols (`BAC-P`) have no known KIS form, so they come back empty and rely on the batch.

### Domestic dividends

Dividends for `KRW` securities come from the KSD dividend schedule: `GET /uapi/domestic-stock/v1/ksdinfo/dividend`, `tr_id` `HHKDB669102C0`, per 6-digit `Security.symbol`. KIS gives only the record date (see the ex-dividend date in `securities.md`). More than 20 pages → 502, for the same reason as the US dividends. How `DividendFetcher` stores them is in `securities.md`.

### Domestic splits

`KisClient.getFaceValueChanges(symbol, fromYmd, toYmd)` uses 예탁원정보(액면교체일정):

- `GET /uapi/domestic-stock/v1/ksdinfo/rev-split`, `tr_id` `HHKDB669105C0`, `MARKET_GB=0`; the range is on `record_date`. At most 100 rows and no continuation, so it is called per security.
- One share becomes `inter_bf_face_amt ÷ inter_af_face_amt` shares (500 → 100 = 5, 500 → 2500 = 0.2). `list_dt` is the first trading day at the new price, empty until decided.
- ETF splits and bonus issues (무상증자) are not in this API, so an admin registers them (see `admin.md`).

### Domestic market holidays

`KisClient.getMarketDays(fromYmd)` uses 국내휴장일조회:

- `GET /uapi/domestic-stock/v1/quotations/chk-holiday`, `tr_id` `CTCA0903R`, `BASS_DT` = first day, empty `CTX_AREA_NK`/`CTX_AREA_FK`. Returns 24 calendar days, weekends included; more pages exist (`tr_cont: M`) but are not followed.
- KIS asks for **one call a day** because the service is tied to its ledger system ([official sample](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_stock/chk_holiday/chk_holiday.py)), so only the batch job `market-holidays` calls it.
- `opnd_yn` = the stock market is open (the field to use). `bzdy_yn` = banks are open. `tr_day_yn` is `Y` even on weekends. Checked 2026-12-29: 12-31 is `opnd_yn` N, `bzdy_yn` Y; 01-01 is N for both.

### Overseas dividend APIs (not used)

Checked 2026-11 (KO/O) and not used:

- 해외주식 기간별권리조회 (`/uapi/overseas-price/v1/quotations/period-rights`, `CTRGT011R`, `RGHT_TYPE_CD=03`) returns per-share cash dividends back to about 2017, complete (older years have gaps; 100 rows/page, `tr_cont` paging), but has no payment date (only `bass_dt`/`acpl_bass_dt`) and lags new announcements.
- 해외주식 권리종합 (`rights-by-ice`, `HHDFS78330900`) has ex/record/payment dates but no amount and only about 4 years.
- Since `paymentDate` is part of the `Dividend` PK, mixing them with Massive rows would duplicate dividends, so USD history stays at Massive's 2 years.

### KIS order executions

The KIS import (`POST /balance/kis`) takes order executions from the local trgetter tool, not from `KisClient`. Its exchange codes are `NASD`/`NYSE`/`AMEX`, not the price API's `NAS`/`NYS`/`AMS` (see `broker-import.md`).
