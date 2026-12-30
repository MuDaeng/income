# Batch app

`apps/batch` is the daily jobs app (`NestFactory.createApplicationContext`, no HTTP). `BatchModule` imports `DatabaseModule`, `ScheduleModule.forRoot()` (`@nestjs/schedule`) and the `@app/common` modules `SecurityImportModule`, `TokenModule`, `BatchHistoryModule` and `RequestLogModule`, plus its own `BatchNotificationModule` (`apps/batch/src/notification/`) and `BatchSecurityModule` (`apps/batch/src/security/`).

Like api's `restapi/`, the cron entry layer lives in `apps/batch/src/scheduler/`: `BatchJobs` (`scheduler/batch.jobs.ts`) holds the `@Cron` jobs. The app root keeps only `main.ts` and `batch.module.ts`.

## Commands

- `npm run build:batch` / `npm run start:batch` / `npm run start:batch:dev` / `npm run start:batch:prod` (output in `dist/apps/batch`).
- Run one job now and exit: `node dist/apps/batch/main --run=<exchange-rates|domestic-securities|overseas-securities|market-holidays|domestic-dividends|notifications|us-daily-prices|us-dividends-backfill|us-daily-prices-backfill|domestic-daily-prices|expired-tokens|request-log-cleanup>`. Exit code 1 on failure.
- On startup the app logs each job's next run.

## Schedule

All jobs use `timeZone: 'Asia/Seoul'` (`SEOUL_TIME_ZONE`) and `waitForCompletion`.

| Time (KST) | Job name | What it does |
|---|---|---|
| 16:00 | `exchange-rates` | USD/KRW rates: `ExchangeRateFetcher.importFromMassive` for the last 7 days, so missed days self-heal. |
| 17:00 | `domestic-securities` | Domestic listings: `SecurityFetcher.importFromToss(DOMESTIC_MARKETS)` = KOSPI·KOSDAQ. |
| 08:00 | `overseas-securities` | Overseas listings: `SecurityFetcher.importFromToss(OVERSEAS_MARKETS)` = NYSE·NASDAQ·AMEX. |
| 07:30 | `market-holidays` | Upcoming market holidays, KR and US (below). |
| 07:45 | `domestic-dividends` | Dividends and splits of held domestic securities (below). |
| 08:30 | `notifications` | Web push for ex-dividend dates, payments and dividend cuts (see `notifications.md`). |
| 14:30 | `us-daily-prices` | US daily prices + US dividends + US stock splits (below). |
| 13:30 | `domestic-daily-prices` | Domestic stock + ETF daily prices (below). |
| 00:00 | `expired-tokens` | Expired login sessions (below). |
| 04:00 | `request-log-cleanup` | API request logs and notification logs older than 90 days (below). |

### `us-daily-prices` (14:30 KST)

- `UsDailyPriceFetcher.importFromMassive` for the 7 days up to yesterday in America/New_York, i.e. the trading day that just closed.
- Then `UsDividendFetcher.importFromMassive` (`libs/common/src/security/us-dividend.fetcher.ts`) for ex-dividend dates from 60 days before `to` (`US_DIVIDEND_LOOKBACK_DAYS`) to `to` + 1 year (`US_DIVIDEND_FUTURE_YEARS`), so announced future dividends show up as `scheduled`, moved payment dates are followed, and dividends announced in another currency get the rate of their payment date (`external-clients.md`).
- Then `UsStockSplitFetcher.importFromMassive` for every US split from today − 2 years on, announced ones included (one or two Massive calls), so missed days self-heal. When only this step fails, prices and dividends stay saved and the job is `FAILED` with their results in the message.
- The job result is `{ prices, dividends, splits }`.
- 14:30 KST is 00:30 ET (01:30 in US summer time). One Massive call per weekday, about 30 s. A stored US holiday is left out (`skipHolidays`) once a later trading day has prices and the holiday has none, so each one is asked at least once while the job runs daily and a wrong holiday does not lose a day's prices.
- Massive Basic only serves a day's data after midnight US Eastern (13:00/14:00 KST), so the job must not be scheduled earlier. Earlier requests get 403 "before end of day", which `MassiveClient` throws as `MassiveDataNotReadyException`; the import then stops at that date and returns what it saved instead of failing.

### `domestic-daily-prices` (13:30 KST)

- `DomesticDailyPriceFetcher.importFromDataGoKr` (`libs/common/src/security/domestic-daily-price.fetcher.ts`), today − 4 days → today KST.
- data.go.kr publishes a business day late, so the latest bar is usually the previous business day. About 3 s.
- Stock API then ETF API, 10,000-row pages, ranges split by calendar month, only ISINs of `KRW` securities saved.

### `market-holidays` (07:30 KST)

`MarketHolidayFetcher.importAll` (`libs/common/src/security/market-holiday.fetcher.ts`) stores upcoming weekdays without a regular session in `MarketHoliday` (PK `market` `KR`/`US` + local `date`). Early closes are trading days and are not stored. Uses: see Trading days in `securities.md`.

- `KR`: KIS, the next 24 days in one call. KIS asks for one call a day, so do not run the job repeatedly with `--run=`.
- `US`: Massive, about a year ahead.
- Within the period the source covered, stored dates it no longer lists are deleted (a cancelled holiday). Past holidays stay, since no source gives them back.
- The two markets are independent: when one fails (or returns no dates) the other is saved and the job is `FAILED`. Calculations go on with the stored rows and weekends.

### `domestic-dividends` (07:45 KST)

`HeldDividendRefresher.refreshAll` (`apps/batch/src/security/held-dividend.refresher.ts`) refreshes the KIS dividends and face-value changes of `KRW` securities, so announcements are stored before the 08:30 notifications even when nobody opened the app.

- Targets: any user holds it, or its last sale is within 1 year (`needsRefresh`, the same rule as `/balance/dividends`). A security sold on or after its ex-date still gets a payment notification, and its payment date is often set or moved after the sale.
- Each security goes through `DomesticDividendRefresher`, the class the query APIs use, so the range and the once-a-day `SecuritySearch` record are shared: what one side fetched today the other skips. See `securities.md`.
- One security at a time with a 200 ms pause (`SECURITY_INTERVAL_MS`), about 10 KIS calls a second at most. The token is the one stored in `ClientToken`; after an expiry the first call reissues it for the rest (see `external-clients.md`).
- Result: `{ securities, dividends: { updated, skipped, failed }, splits: { … } }`. A failed security does not stop the others and is retried by the next query API call. When dividends (or splits) failed for every security tried, the job is `FAILED`.

### `expired-tokens` (00:00 KST)

- `TokenProvider.deleteExpiredRefreshTokens` (`TokenModule` in `libs/common/src/auth/`) deletes every `Token` row whose `updatedAt` is older than `JWT_REFRESH_EXPIRES_IN`. Each issue/reissue updates the row, so such a row's refresh token has expired.
- `AuthService.loginWithOauth` also prunes the logging-in user's expired rows.

### `request-log-cleanup` (04:00 KST)

- `RequestLogWriter.deleteBefore` (`libs/common/src/request-log/`) deletes every `RequestLog` row whose `requestedAt` is before `todayInSeoul()` − 90 days (`LOG_RETENTION_DAYS`) at 00:00 KST, in one `delete` with `LessThan`.
- `NotificationLogWriter.deleteBefore` then does the same for `NotificationLog.sentAt`.
- The job result is `{ deleted, notificationLogs: { deleted } }`. See `request-log.md` and `notifications.md`.

### `notifications` (08:30 KST)

`DividendNotifier.notifyToday` sends today's dividend notifications to the users who agreed. The result is `{ skipped: true }` while the server has no VAPID keys, otherwise per type `{ users, sent, expired, failed }` (`users` = notified users, the rest devices). A push service rejecting a message is not a job failure. Rules in `notifications.md`.

### `us-dividends-backfill` (no schedule)

`--run=us-dividends-backfill` loads US dividends with the fetcher's default range (today − 2 years → today + 1 year, the Massive Basic limit). Run it once after deploying the batch move, and again if USD dividends ever go missing. It also fills `Dividend.special` for rows stored before that column (see `dividends.md`), and the same-day dividends that overwrote each other before the PK was widened (`securities.md`) and dividends in another currency once stored as dollars (`external-clients.md`).

### `us-daily-prices-backfill` (no schedule)

`--run=us-daily-prices-backfill` reloads US daily prices from 2 years ago (US Eastern today − 2 years + 1 day) to yesterday, about 520 Massive calls (one per weekday, stored holidays included, so it also fills a day that was wrongly stored as a holiday; longer when 429 retries kick in).

Run it once after deploying stock splits. Before that change Massive bars were stored split-adjusted (`adjusted=true`), so for securities that split in the last 2 years the stored closes **before** the split date are on the wrong basis and past valuations (`/balance/returns` start value, `/balance/monthly`) are off until the reload. Other securities are the same either way. The reload starts at 2024-12-30, so the closes before that were converted back to traded prices from the stored splits, once, by the migration `RestoreOldUsPrices`.

## Failures

A failed job is logged, reported to the admins who agreed to `BATCH_FAILED` (see `notifications.md`) and returns false; the process keeps running.

## BatchHistory

Every run (cron or `--run=`) is recorded in `BatchHistory` (`libs/common/src/batch/`, table `batch_history`) by `BatchHistoryWriter` (`libs/common/src/batch/batch-history.writer.ts`, from `BatchHistoryModule`):

- `start` saves a `RUNNING` row.
- `finish` sets `SUCCESS` (result JSON) or `FAILED` (error message, cut to 10,000 chars), plus `finishedAt` and `durationMs`.
- A row left `RUNNING` means the process died mid-run.
- History save errors are only logged and never fail the job.

pm2 logs are flushed on every deploy, so check history in MySQL:

```sql
SELECT * FROM batch_history WHERE name = 'us-daily-prices' ORDER BY startedAt DESC LIMIT 10;
```

Admins can also read it through `GET /admin/batch-histories` (see `admin.md`).

## Import fetchers are batch only

`libs/common` holds the bulk import fetchers in `security/`: `SecurityFetcher`, `ExchangeRateFetcher`, `UsDailyPriceFetcher`, `UsDividendFetcher`, `UsStockSplitFetcher`, `DomesticDailyPriceFetcher` and `MarketHolidayFetcher`, all provided by one `SecurityImportModule` (`security/security-import.module.ts`).

- The api app has no public import (bulk data collection) endpoints. They were removed because any Google account could trigger unbounded external API calls. To backfill, run a batch job with `--run=`.
- In api, `KRW` dividends and the one-day price top-up (`KRW` and `USD`, from KIS) arrive only through `SecurityRefresher` (see `securities.md`).
- `USD` dividends and splits come only from the batch, so the api never calls Massive.
- `KRW` dividends and splits have no all-securities import (KIS is asked per security): the batch refreshes held securities (`domestic-dividends`), the query APIs any security they show.
