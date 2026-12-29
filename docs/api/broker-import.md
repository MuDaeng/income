# Broker imports (Toss, KIS, Kiwoom)

Each import rebuilds one account from the broker's trade list in one `@Transactional()` call. All are JWT, 201, in `BalanceService`.

## Shared parts (`balance.service.ts`)

- Setup step `resetImportAccount`: lock owner (`AccountWriter.lockOwner`) → resolve the account (`AccountWriter.resolve`) → `PurchaseWriter.removeByAccount` (deletes all its rows and `UserBalance`s).
- Save step `saveImportedTrades`: all buys appended oldest date first (append loop), then all sells processed oldest sale first, each by `PurchaseWriter.sellLifo` (newest purchase first). Held < quantity → 400 and everything rolls back.
- Swagger base classes in `restapi/dto/bulk-register-balance.dto.ts`: `BulkRegisterBalanceRequestDto`, `TrgetterBulkRegisterBalanceDto` (= + `accountNo`), `BulkRegisterBalanceResultDto`.
- Test module `apps/api/test/balance/restapi/bulk-register-module.ts` (`bulkRegisterMocks`, `createBulkRegisterModule`).
- KIS/Kiwoom only: `hasTradeAmount` (quantity > 0, and price > 0 for buys). Toss keeps its own null-only check because transfers have no price.
- Sale terms (`purchases.md`, Selling): Toss `filledPrice` + `exchangeRate`, KIS `executedPrice`, Kiwoom `price`, null when missing or 0. KIS and Kiwoom send no rate, so `saleExchangeRate` is null. Re-importing an account therefore replaces estimated sale prices with real ones.
- USD purchase exchange rate: `PurchaseRateReader.resolveForSave` (see `purchases.md`).
- Amount/price are truncated by currency with no daily-price/range check.
- No `SecurityRefresher` call.
- Enum fields in the schemas accept unknown strings (`lenientEnum`; brokers may add values).
- A full Toss history exceeds Express's default 100kb JSON limit (413), so `main.ts` sets `app.useBodyParser('json', { limit: '1mb' })`.

## Toss: `POST /balance/toss`

`BalanceService.bulkRegisterToss`, body `restapi/dto/bulk-register-balance-toss.schema.ts` = `{ accountId?, transactionList, confirmedTransfersOut? }`.

- Account: `AccountWriter.resolve(userId, TOSS, accountId)` (first Toss account, or a new `NORMAL` one).
- Buys = `BUY` + remaining `SECURITIES_TRANSFER_IN`. Sells = `SELL` + confirmed `SECURITIES_TRANSFER_OUT`.
- The type lists are `BUY_TYPES` / `SELL_TYPES` at the top of `balance.service.ts`.
- Security = `isinCode` (`Security.id`).
- Buys: `amount = quantity`, `price = filledPrice` (`truncateByCurrency`), no daily-price/range check. Exchange rate = the item's `exchangeRate`, else the USD rate on or before the date (KRW → null).
- Transfers in (event/fractional-share grants, stock dividends, moves from other brokers) have no `filledPrice`, so the price is the latest stored close on or before the trade date (`DailyPriceReader.findLatestOnOrBefore`, one query per transfer). For shares moved from another broker this is not the real cost. Shares received from a stock split also come as a transfer in, so they are counted twice with the split conversion (see `stock-splits.md`, Limits). No close → skipped (`입고일 시세 없음`).
- Skipped and listed in `skipped` with a reason: cancellations, unknown/null ISINs (e.g. option expiries, which have no ISIN), items without quantity, a `BUY` without `filledPrice`. Other types (`DEPOSIT`, `DIVIDEND` …) are ignored.
- The response also has `accountId`.

### Trade date

`balance/toss-trade-date.ts`: Toss's `settlementDate` is 2 trading days after the real fill, so every trade (KR and US) is dated `settlementDate` − 2 KRX trading days (`tradingDayBefore`, `libs/common/src/security/trading-day.ts`). `transactionTime`/`marketCountry` are not used for the date.

Trading days and holidays come from one `TradingDayReader.findCalendar(KR, min settlementDate − 14 days, max settlementDate)` call (see Trading days in `securities.md`). When the stored prices don't cover a date, weekends and stored holidays are skipped instead.

### Stock lending (주식 빌려주기)

Lending out shows up as `SECURITIES_TRANSFER_OUT` and the return as `SECURITIES_TRANSFER_IN`, with no field telling them apart from real transfers. So `offsetTossLending` (`balance/toss-lending.ts`) runs per ISIN in settlement date → transaction time order:

- A transfer out is treated as lent (not sold) unless its key is in `confirmedTransfersOut`.
- A later transfer in first pays back the oldest outstanding lent quantity (partial returns too); only the excess is bought (at the stored close).
- Offset items go to `skipped` (`빌려주기 반환`, `빌려주기 출고(반환됨)`).
- Outstanding lent transfers come back in `lentTransfers` (`{ key, remainingQuantity }`).
- Key = `{ isinCode, settlementDate, quantity, index }`. `index` = order among transfers out with the same ISIN/date/quantity, by transaction time; quantity is normalised so `10` = `10.000000`.
- The client sends a key back in `confirmedTransfersOut` when that transfer out really left; it is then sold LIFO with `saleKind` `TRANSFER_OUT`, without a price, so it makes no realized profit.

## KIS: `POST /balance/kis`

`BalanceService.bulkRegisterKis`, body `restapi/dto/bulk-register-balance-kis.schema.ts` = `{ accountId?, accountNo?, transactionList }`: one element of the local trgetter tool's `GET /tr/kis` response, sent as is. `accountNo` is accepted but not stored.

- Rebuilds one 한국투자증권 account per request: `AccountWriter.resolve(userId, KOREA_INVESTMENT, accountId)` (first 한국투자증권 account, or a new `NORMAL` one), `removeByAccount`, then buys oldest `orderDate` first, then sells oldest first by `sellLifo`.
- With several KIS accounts the client calls it once per account, passing each `accountId`. Omitted = the first 한국투자증권 account is overwritten every time.
- KIS order executions (`KisOrderExecution`: `market`, `orderDate` (overseas = local US date), `orderNo`, `side` BUY/SELL, `symbol`, `exchange`, `currency`, `executedQuantity`, `executedPrice` = average fill price) have no ISIN, settlement date, exchange rate, transfers or cancellations. So:
  - Security: found by `Security.symbol` + `currency` (one `findBy({ symbol: In(...) })`). Overseas class shares `BRK/B` → `BRK.B` with `fromKisOverseasSymbol`. Several US matches → the one whose `market` equals `fromKisOrderExchange(exchange)` (`NASD`/`NYSE`/`AMEX`, not the price API's `NAS`/`NYS`/`AMS`), else skipped. This is `kisSecurityOf`, `balance/kis-security.ts`.
  - Trade date: `orderDate` as is.
  - USD purchase exchange rate: the latest USD rate on or before `orderDate` (`PurchaseRateReader.resolveForSave` with no input; none → null, KRW → null).
  - Amount/price: `executedQuantity`/`executedPrice` truncated by currency, no daily-price check.
- Skipped (`skipped`: `{ side, symbol, orderDate, orderNo, reason }`): side not BUY/SELL (`매매 구분 없음`), no security (`종목을 찾을 수 없음`), quantity (or a buy's price) null or 0 (`수량 또는 단가 없음`).
- Response `{ accountId, deletedCount, boughtCount, soldCount, skipped }`.

## Kiwoom: `POST /balance/kiwoom`

`BalanceService.bulkRegisterKiwoom`, body `restapi/dto/bulk-register-balance-kiwoom.schema.ts` = `{ accountId?, accountNo?, transactionList }`: one element of trgetter's `GET /tr/kiwoom` response (always one; a Kiwoom app key is bound to one account), sent as is. `accountNo` is not stored.

Works like the KIS import: one account per request and `@Transactional()`, `AccountWriter.resolve(userId, KIWOOM, accountId)`, `removeByAccount`, `saveImportedTrades`. Pass `accountId` per call when there are several Kiwoom accounts.

Differences:

- Kiwoom trades (`KiwoomTransaction`: `market` DOMESTIC/US, `tradeDate`, `executionDate`, `tradeNo`, `side`, `symbol`, `isinCode`, `quantity`, `price`) carry an ISIN, so the security is `isinCode` = `Security.id` (one `findBy({ id: In(...) })`, like Toss). `commission`/`tax`/`netAmount`/`name`/`exchange`/`currency`/`amount` are dropped by the schema.
- Trade date: `executionDate` (domestic execution date; the domestic `tradeDate` is the settlement date), else `tradeDate`. US trades only have `tradeDate` = Kiwoom ledger `deal_dt`, used as is; it is not verified whether that is the US execution or settlement date.
- USD purchase rate = the latest USD rate on or before that date (no rate in the data).
- `side` may be null or a raw Kiwoom remark.
- Skipped (`skipped`: `{ side, symbol, isinCode, tradeDate, tradeNo, reason }`, `tradeDate` = the date used): side not BUY/SELL (`매매 구분 없음`), no/unknown ISIN (`종목을 찾을 수 없음`), quantity (or a buy's price) missing or 0 (`수량 또는 단가 없음`).
- Response `{ accountId, deletedCount, boughtCount, soldCount, skipped }`.
