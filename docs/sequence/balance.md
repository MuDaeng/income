# BalanceController (`/balance`)

`apps/api/src/balance/restapi/balance.controller.ts` → `BalanceService`, `DividendHistoryService`, `DividendMetricsService`, `DividendForecastService`, `PeriodReturnService`, `MonthlyBalanceService`, `CapitalGainsService` (`apps/api/src/balance/restapi/`)

- 모든 라우트가 JWT(Bearer) 인증이다(`@UseGuards(AuthGuard('jwt'))`). 요청 제한은 기본(IP당 분당 100회).
- Guard 흐름(인증 실패 401·권한 없음 403·요청 제한 429)과 입력 검증(400)은 [README](./README.md#공통-요청-흐름)에 한 번만 적고, 다이어그램에는 그리지 않는다.
- 쓰기 엔드포인트(`POST`·`PATCH`·`DELETE`)는 `@Transactional()` 안에서 먼저 `AccountWriter.lockOwner`로 `User` 행을 잠근다. 같은 사용자의 쓰기가 순서대로 실행되어 sequence와 `UserBalance`가 겹치지 않는다.
- 매수분 하나는 (`securityId`, `purchaseDate`, `sequence`)로 정해진다. sequence는 계좌와 상관없이 같은 사용자·종목·매수일 안의 max + 1이다.
- `SecurityRefresher.refresh`의 자세한 흐름(KIS 배당·시세 갱신)은 [daily-security.md](./daily-security.md#get-daily-securities)에 있다. 이 파일에서는 `refresh(security)` 호출로만 표시한다.
- 매수분 하나를 돌려주는 쓰기 엔드포인트(`POST /balance`, `/sale`, `/sale/bulk`, `PATCH /balance/purchases`, `/purchases/sale`, `/purchases/account`)의 응답은 `PurchaseBalanceResponse`(`restapi/dto/purchase-balance.dto.ts`)다. 필드는 `PurchaseDateBalance` 엔티티 컬럼과 같고(`userId`, `accountId`, `securityId`, `purchaseDate`, `sequence`, `amount`, `price`, `saleDate`, `exchangeRate`, `salePrice`, `saleExchangeRate`, `saleKind`(미매도면 null), `createdAt`, `updatedAt`), 서비스가 `toPurchaseBalanceResponse`로 옮겨 담아 relation(`userBalance`)은 내보내지 않는다.

## POST /balance

매수 잔고 하나를 등록한다. 종목·매수일 시세·가격 범위를 검증하고, 계좌를 정해 `UserBalance`와 `PurchaseDateBalance`를 저장한다. 트랜잭션이 커밋된 뒤 그 종목의 배당·시세를 갱신한다(실패해도 등록 결과는 그대로).

- 인증: JWT(Bearer)
- 입력: body `registerBalanceSchema` (`securityId`, `securityCompany`, `accountId?`, `purchaseDate`, `amount`, `price`, `saleDate?`, `exchangeRate?`, `saleDate ≥ purchaseDate`)
- 응답: 201 `PurchaseBalanceResponse`
- 예외: 종목 없음 404, 매수일 시세 없음 400, 가격이 그날 저가~고가 밖 400, 계좌 404/400

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant ARd as AccountReader
    participant UR as UserRepository
    participant AR as AccountRepository
    participant SR as SecurityRepository
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant PRR as PurchaseRateReader
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant PW as PurchaseWriter
    participant UBR as UserBalanceRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant RF as SecurityRefresher
    participant DB as MySQL
    C->>BC: POST /balance { securityId, securityCompany, accountId?, purchaseDate, amount, price, saleDate?, exchangeRate? } → register(user, body)
    BC->>BS: registerBalance(user, body)
    BS->>BS: saveBalance(user, body)
    Note over BS,DB: @Transactional() 시작 (saveBalance)
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    end
    BS->>DPR: findOn(securityId, purchaseDate)
    DPR->>DSR: findOneBy({ id, date })
    DSR->>DB: SELECT daily_security WHERE id = ? AND date = ?
    alt 매수일 시세 없음
        BS-->>C: 400 해당 매수일의 시세가 없습니다.
    end
    BS->>BS: amount·price = truncateByCurrency(종목 통화)
    alt price가 lowestPrice보다 작거나 highestPrice보다 큼
        BS-->>C: 400 매수 가격이 해당일 저가~고가 범위를 벗어났습니다.
    end
    BS->>PRR: resolveForSave(currency, 입력 환율, purchaseDate)
    alt KRW 종목
        PRR-->>BS: null
    else 입력 환율 있음
        PRR-->>BS: truncateRate(입력값)
    else 입력 없음
        PRR->>ERR: findUsdOnOrBefore(purchaseDate)
        ERR->>DERR: findOne(where currency USD·date ≤ purchaseDate, order date DESC)
        DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD AND date ≤ ? ORDER BY date DESC LIMIT 1
        ERR-->>PRR: DailyExchangeRate 또는 null
        PRR-->>BS: truncateRate(closingRate) 또는 null
    end
    BS->>AW: resolve(userId, securityCompany, accountId?)
    alt accountId 있음
        AW->>ARd: getOwned(userId, accountId)
        ARd->>AR: findOneBy({ userId, id })
        AR->>DB: SELECT account WHERE userId = ? AND id = ?
        alt 내 계좌 아님
            ARd-->>C: 404 존재하지 않는 계좌입니다.
        end
        alt 계좌 증권사 ≠ securityCompany
            AW-->>C: 400 계좌의 증권사가 입력한 증권사와 다릅니다.
        end
    else accountId 없음
        AW->>ARd: findByUser(userId, securityCompany)
        ARd->>AR: find(where userId·securityCompany, order id ASC)
        AR->>DB: SELECT account WHERE userId = ? AND securityCompany = ?
        opt 그 증권사 계좌 없음
            AW->>AW: create(userId, securityCompany, NORMAL)
            AW->>AR: findOne(where userId, order id DESC) 후 save(id = max + 1)
            AR->>DB: SELECT max id, INSERT account
        end
    end
    AW-->>BS: Account
    BS->>PW: append({ userId, accountId, securityId, purchaseDate, amount, price, saleDate, exchangeRate })
    PW->>PW: ensureUserBalance(userId, accountId, securityId)
    PW->>UBR: existsBy({ userId, accountId, securityId })
    UBR->>DB: SELECT 1 FROM user_balance WHERE ...
    opt 보유 종목 행 없음
        PW->>UBR: save(create(...))
        UBR->>DB: INSERT user_balance
    end
    PW->>PW: saveWithNextSequence(purchase)
    PW->>PDBR: findOne(where userId·securityId·purchaseDate, order sequence DESC)
    PDBR->>DB: SELECT purchase_date_balance ... ORDER BY sequence DESC LIMIT 1
    PW->>PDBR: save(create({ ...purchase, sequence: max + 1 }))
    PDBR->>DB: INSERT purchase_date_balance
    PW-->>BS: PurchaseDateBalance
    Note over BS,DB: 커밋
    BS->>RF: refresh(security) (daily-security.md 참고, 실패해도 예외 없음)
    RF-->>BS: void
    BS->>BS: toPurchaseBalanceResponse(saved)
    BS-->>BC: PurchaseBalanceResponse
    BC-->>C: 201 PurchaseBalanceResponse
```

## POST /balance/sale

미매도 매수분 하나(종목·매수일·sequence)의 전량 또는 일부를 매도일로 매도 처리한다. 같은 매도일·매수가·환율·계좌·매도가·매도 환율·매도 종류의 매도 행이 있으면 거기에 합친다.

- 인증: JWT(Bearer)
- 입력: body `sellBalanceSchema` (`securityId`, `purchaseDate`, `sequence`, `amount`, `saleDate`, `salePrice?`, `saleExchangeRate?`, `saleDate ≥ purchaseDate`)
- 응답: 201 `PurchaseBalanceResponse` (매도 처리된 행)
- 예외: 미매도 매수분 없음 404, 종목 없음 404, 매도 수량이 보유 수량보다 많음 400

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant SR as SecurityRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant DB as MySQL
    C->>BC: POST /balance/sale { securityId, purchaseDate, sequence, amount, saleDate } → sell(user, body)
    BC->>BS: sellBalance(user, body)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>PDBR: findOne(where userId·securityId·purchaseDate·sequence·saleDate IS NULL)
    PDBR->>DB: SELECT purchase_date_balance WHERE ... AND saleDate IS NULL
    alt 매수분 없음
        BS-->>C: 404 매도할 보유 잔고가 없습니다.
    end
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    end
    BS->>DB: StockSplitReader.findBySecurityIds: SELECT stock_split WHERE id IN (securityId)
    BS->>PW: sell(source, amount, saleDate, currency, splits, saleTermsOf(입력))
    opt PurchaseWriter.sell
        PW->>PW: restatePurchase(기준일과 매도일 사이에 분할이 있으면 수량·단가를 매도일 기준으로 환산, basisDate = saleDate)
        alt amount가 보유 수량보다 큼
            PW-->>C: 400 매도 수량이 보유 수량보다 많습니다. (트랜잭션 롤백)
        end
        PW->>PDBR: findOne(같은 userId·accountId·securityId·purchaseDate·saleDate·price·exchangeRate·basisDate·salePrice·saleExchangeRate·saleKind 의 매도 행)
        PDBR->>DB: SELECT purchase_date_balance WHERE ... AND saleDate = ? AND price = ? AND exchangeRate = ?(또는 IS NULL)
        PDBR-->>PW: 합칠 매도 행(sold) 또는 null
        alt 전량 매도 (amount = 보유 수량)
            alt sold 없음
                PW->>PDBR: save(source) (saleDate와 매도 조건 설정)
                PDBR->>DB: UPDATE purchase_date_balance SET saleDate = ?
            else sold 있음
                PW->>PDBR: delete(source PK)
                PDBR->>DB: DELETE 미매도 행
                PW->>PDBR: save(sold) (수량 합산)
                PDBR->>DB: UPDATE sold SET amount = ?
            end
        else 일부 매도
            PW->>PDBR: save(source) (보유 수량 − amount)
            PDBR->>DB: UPDATE source SET amount = ?
            alt sold 있음
                PW->>PDBR: save(sold) (수량 합산)
                PDBR->>DB: UPDATE sold SET amount = ?
            else sold 없음
                PW->>PW: saveWithNextSequence(새 매도 행, 매수가·환율·계좌는 source 값)
                PW->>PDBR: findOne(max sequence) 후 save
                PDBR->>DB: SELECT max sequence, INSERT 매도 행
            end
        end
    end
    PW-->>BS: PurchaseDateBalance
    BS->>BS: toPurchaseBalanceResponse(saved)
    BS-->>BC: PurchaseBalanceResponse
    BC-->>C: 201 PurchaseBalanceResponse
```

## POST /balance/sale/bulk

계좌별 일괄매도. 계좌(`accountId`, 없으면 그 증권사의 첫 계좌)의 미매도 매수분 중 매도일 이전(포함)에 산 것을 매수일 최근 순(같은 날은 sequence 큰 순)으로 수량만큼 매도한다(LIFO).

- 인증: JWT(Bearer)
- 입력: body `bulkSellBalanceSchema` (`securityId`, `securityCompany`, `accountId?`, `amount`, `saleDate`, `salePrice?`, `saleExchangeRate?`)
- 응답: 201 `PurchaseBalanceResponse[]` (처리 순서)
- 예외: 계좌 404/400, 종목 없음 404, 대상 보유 수량 합계 부족 400(아무것도 매도하지 않음)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant ARd as AccountReader
    participant UR as UserRepository
    participant AR as AccountRepository
    participant SR as SecurityRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant DB as MySQL
    C->>BC: POST /balance/sale/bulk { securityId, securityCompany, accountId?, amount, saleDate } → bulkSell(user, body)
    BC->>BS: bulkSellBalance(user, body)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>AW: resolve(userId, securityCompany, accountId?)
    alt accountId 있음
        AW->>ARd: getOwned(userId, accountId)
        ARd->>AR: findOneBy({ userId, id })
        AR->>DB: SELECT account WHERE userId = ? AND id = ?
        alt 내 계좌 아님
            ARd-->>C: 404 존재하지 않는 계좌입니다.
        end
        alt 계좌 증권사 ≠ securityCompany
            AW-->>C: 400 계좌의 증권사가 입력한 증권사와 다릅니다.
        end
    else accountId 없음
        AW->>ARd: findByUser(userId, securityCompany)
        ARd->>AR: find(where userId·securityCompany, order id ASC)
        AR->>DB: SELECT account WHERE userId = ? AND securityCompany = ?
        opt 그 증권사 계좌 없음
            AW->>AW: create(userId, securityCompany, NORMAL)
            AW->>AR: findOne(where userId, order id DESC) 후 save(id = max + 1)
            AR->>DB: SELECT max id, INSERT account
        end
    end
    AW-->>BS: Account
    Note over AW,DB: 그 증권사 계좌가 없으면 여기서 일반 계좌를 만든다 (이후 400이면 롤백)
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    end
    BS->>BS: amount = truncateByCurrency(amount, currency)
    BS->>DB: StockSplitReader.findBySecurityIds: SELECT stock_split WHERE id IN (securityId)
    BS->>PW: sellLifo(userId, accountId, securityId, amount, saleDate, currency, splits)
    PW->>PDBR: find(where userId·accountId·securityId·saleDate IS NULL·purchaseDate ≤ saleDate, order purchaseDate DESC·sequence DESC)
    PDBR->>DB: SELECT 미매도 매수분 ORDER BY purchaseDate DESC, sequence DESC
    PDBR-->>PW: sources
    PW->>PW: sources마다 restatePurchase(분할이 끼면 매도일 기준으로 환산), held = sumDecimals(sources.amount)
    alt 매도 수량이 held보다 많음
        PW-->>C: 400 매도 수량이 보유 수량보다 많습니다. (트랜잭션 롤백)
    end
    loop 남은 수량이 0이 될 때까지 sources 순서대로 (LIFO)
        PW->>PW: sellPortion(source, min(남은 수량, source.amount), saleDate, currency)
        PW->>PDBR: findOne(같은 userId·accountId·securityId·purchaseDate·saleDate·price·exchangeRate·basisDate·salePrice·saleExchangeRate·saleKind 의 매도 행)
        PDBR->>DB: SELECT purchase_date_balance WHERE ... AND saleDate = ? AND price = ? AND exchangeRate = ?(또는 IS NULL)
        PDBR-->>PW: 합칠 매도 행(sold) 또는 null
        alt 전량 매도 (amount = 보유 수량)
            alt sold 없음
                PW->>PDBR: save(source) (saleDate와 매도 조건 설정)
                PDBR->>DB: UPDATE purchase_date_balance SET saleDate = ?
            else sold 있음
                PW->>PDBR: delete(source PK)
                PDBR->>DB: DELETE 미매도 행
                PW->>PDBR: save(sold) (수량 합산)
                PDBR->>DB: UPDATE sold SET amount = ?
            end
        else 일부 매도
            PW->>PDBR: save(source) (보유 수량 − amount)
            PDBR->>DB: UPDATE source SET amount = ?
            alt sold 있음
                PW->>PDBR: save(sold) (수량 합산)
                PDBR->>DB: UPDATE sold SET amount = ?
            else sold 없음
                PW->>PW: saveWithNextSequence(새 매도 행, 매수가·환율·계좌는 source 값)
                PW->>PDBR: findOne(max sequence) 후 save
                PDBR->>DB: SELECT max sequence, INSERT 매도 행
            end
        end
    end
    PW-->>BS: PurchaseDateBalance[] (처리 순서)
    BS->>BS: 행마다 toPurchaseBalanceResponse
    BS-->>BC: PurchaseBalanceResponse[]
    BC-->>C: 201 PurchaseBalanceResponse[]
```

## POST /balance/toss

Toss 거래내역으로 Toss 계좌 하나의 잔고를 다시 만든다(한 트랜잭션). 그 계좌의 매수분을 모두 지운 뒤, 주식 빌려주기 출고·반환을 상쇄하고, BUY·남은 입고를 등록(시세 검증 없음)하고, SELL·실제 출고를 LIFO 매도한다. Toss API를 호출하지 않고 요청 본문의 거래내역을 쓴다. `SecurityRefresher` 갱신은 하지 않는다.

- 인증: JWT(Bearer)
- 입력: body `bulkRegisterBalanceTossSchema` (`accountId?`, `transactionList[]` 1건 이상, `confirmedTransfersOut[]` 기본 `[]`)
- 응답: 201 `BulkRegisterBalanceTossResponse` (`accountId`, `deletedCount`, `boughtCount`, `soldCount`, `skipped[]`, `lentTransfers[]`)
- 예외: 계좌 404/400, LIFO 매도 시 보유 부족 400(삭제까지 전체 롤백)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant ARd as AccountReader
    participant UR as UserRepository
    participant AR as AccountRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant UBR as UserBalanceRepository
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant DPR as DailyPriceReader
    participant TDR as TradingDayReader
    participant DSR as DailySecurityRepository
    participant PRR as PurchaseRateReader
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: POST /balance/toss { accountId?, transactionList, confirmedTransfersOut } → bulkRegisterToss(user, body)
    BC->>BS: bulkRegisterToss(user, body)
    Note over BS,DB: @Transactional() (실패하면 삭제까지 롤백)
    BS->>BS: resetImportAccount(userId, TOSS, accountId?)
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>AW: resolve(userId, securityCompany, accountId?)
    alt accountId 있음
        AW->>ARd: getOwned(userId, accountId)
        ARd->>AR: findOneBy({ userId, id })
        AR->>DB: SELECT account WHERE userId = ? AND id = ?
        alt 내 계좌 아님
            ARd-->>C: 404 존재하지 않는 계좌입니다.
        end
        alt 계좌 증권사 ≠ securityCompany
            AW-->>C: 400 계좌의 증권사가 입력한 증권사와 다릅니다.
        end
    else accountId 없음
        AW->>ARd: findByUser(userId, securityCompany)
        ARd->>AR: find(where userId·securityCompany, order id ASC)
        AR->>DB: SELECT account WHERE userId = ? AND securityCompany = ?
        opt 그 증권사 계좌 없음
            AW->>AW: create(userId, securityCompany, NORMAL)
            AW->>AR: findOne(where userId, order id DESC) 후 save(id = max + 1)
            AR->>DB: SELECT max id, INSERT account
        end
    end
    AW-->>BS: Account
    BS->>PW: removeByAccount(userId, account.id)
    PW->>PDBR: delete({ userId, accountId })
    PDBR->>DB: DELETE FROM purchase_date_balance WHERE userId = ? AND accountId = ? (매도분 포함)
    PW->>UBR: delete({ userId, accountId })
    UBR->>DB: DELETE FROM user_balance WHERE userId = ? AND accountId = ?
    PW-->>BS: deletedCount
    BS->>BS: trades = transactionType이 BUY·SECURITIES_TRANSFER_IN·SELL·SECURITIES_TRANSFER_OUT인 거래 (나머지 유형은 무시)
    BS->>BS: securityMapOf(isinCode 목록)
    BS->>SRd: findByIds(isins)
    SRd->>SR: findBy({ id: In(중복 제거) }) (목록이 비면 조회 안 함)
    SR->>DB: SELECT security WHERE id IN (...)
    SRd-->>BS: Security[] → Map(id)
    opt trades 있음
        BS->>TDR: findCalendar(KR, 가장 이른 결제일 − 14일, 가장 늦은 결제일)
        TDR->>DPR: findTradingDays(KR, from, to)
        DPR->>DSR: find(select date, where id = 삼성전자, date BETWEEN)
        DSR->>DB: SELECT date FROM daily_security WHERE id = KR7005930003 AND date BETWEEN ? AND ?
        DPR-->>TDR: KRX 거래일 목록
        TDR->>DB: SELECT market_holiday WHERE market = KR AND date BETWEEN ? AND ?
        TDR-->>BS: 거래일과 저장된 휴장일
    end
    loop trades
        alt isCancellation
            BS->>BS: skipped에 취소 거래
        else isinCode로 종목을 못 찾음
            BS->>BS: skipped에 종목을 찾을 수 없음
        else quantity 없음 또는 BUY인데 filledPrice 없음
            BS->>BS: skipped에 수량 또는 단가 없음
        else 처리 대상
            BS->>BS: date = tossTradeDate(settlementDate, 거래일·휴장일) (결제일 − 2거래일)
            BS->>BS: 입출고는 transfers, BUY는 buys(price = filledPrice), SELL은 sells
        end
    end
    BS->>BS: offsetTossLending(transfers, confirmedTransfersOut)
    Note over BS: 출고는 기본으로 빌려주기(대여 중)로 보고 매도하지 않음, confirmedTransfersOut에 있는 출고만 실제 출고. 입고는 앞선 미반환 빌려주기 출고에서 먼저 빼고 남은 수량만 매수
    BS->>BS: returned → skipped 빌려주기 반환, repaid → skipped 빌려주기 출고(반환됨), transfersOut → sells
    loop lending.transfersIn (남은 입고)
        BS->>DPR: findLatestOnOrBefore(securityId, date)
        DPR->>DSR: findOne(where id·date ≤, order date DESC)
        DSR->>DB: SELECT daily_security WHERE id = ? AND date ≤ ? ORDER BY date DESC LIMIT 1
        alt 시세 없음
            BS->>BS: skipped에 입고일 시세 없음
        else 있음
            BS->>BS: buys에 추가 (price = 그 종가, quantity = 남은 수량)
        end
    end
    BS->>BS: lentTransfers = lending.lent (key, remainingQuantity)
    BS->>BS: saveImportedTrades(userId, accountId, buys, sells)
    loop 매수 (date 오름차순, 같은 날은 입력 순서)
        BS->>PRR: resolveForSave(currency, 거래 exchangeRate, date)
        alt KRW 종목
            PRR-->>BS: null
        else 거래 exchangeRate 있음
            PRR-->>BS: truncateRate(입력값)
        else 입력 없음
            PRR->>ERR: findUsdOnOrBefore(date)
            ERR->>DERR: findOne(where currency USD·date ≤ date, order date DESC)
            DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD AND date ≤ ? ORDER BY date DESC LIMIT 1
            ERR-->>PRR: DailyExchangeRate 또는 null
            PRR-->>BS: truncateRate(closingRate) 또는 null
        end
        BS->>PW: append({ userId, accountId, securityId, purchaseDate, amount, price, saleDate, exchangeRate })
        PW->>PW: ensureUserBalance(userId, accountId, securityId)
        PW->>UBR: existsBy({ userId, accountId, securityId })
        UBR->>DB: SELECT 1 FROM user_balance WHERE ...
        opt 보유 종목 행 없음
            PW->>UBR: save(create(...))
            UBR->>DB: INSERT user_balance
        end
        PW->>PW: saveWithNextSequence(purchase)
        PW->>PDBR: findOne(where userId·securityId·purchaseDate, order sequence DESC)
        PDBR->>DB: SELECT purchase_date_balance ... ORDER BY sequence DESC LIMIT 1
        PW->>PDBR: save(create({ ...purchase, sequence: max + 1 }))
        PDBR->>DB: INSERT purchase_date_balance
        PW-->>BS: PurchaseDateBalance
    end
    loop 매도 (date 오름차순)
        BS->>PW: sellLifo(userId, accountId, security.id, 수량, date, currency, splits, 매도가·환율·종류)
        Note over PW,DB: POST /balance/sale/bulk의 sellLifo와 같은 흐름 (보유 부족이면 400, 전체 롤백)
    end
    BS-->>BC: BulkRegisterBalanceTossResponse
    BC-->>C: 201 BulkRegisterBalanceTossResponse
```

## POST /balance/kis

한국투자증권 주문체결내역(계좌 하나)으로 그 계좌의 잔고를 다시 만든다(한 트랜잭션). 그 계좌 매수분을 모두 지운 뒤 매수 체결을 주문일 순으로 등록하고(시세 검증 없음, USD 구매 환율은 주문일 이전 최근 환율) 매도 체결을 LIFO 매도한다. KIS API를 호출하지 않고 요청 본문을 쓴다. 계좌가 여럿이면 계좌마다 호출한다.

- 인증: JWT(Bearer)
- 입력: body `bulkRegisterBalanceKisSchema` (`accountId?`, `accountNo?`, `transactionList[]` 1건 이상)
- 응답: 201 `BulkRegisterBalanceKisResponse` (`accountId`, `deletedCount`, `boughtCount`, `soldCount`, `skipped[]`)
- 예외: 계좌 404/400, LIFO 매도 시 보유 부족 400(전체 롤백)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant ARd as AccountReader
    participant UR as UserRepository
    participant AR as AccountRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant UBR as UserBalanceRepository
    participant SR as SecurityRepository
    participant PRR as PurchaseRateReader
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: POST /balance/kis { accountId?, accountNo?, transactionList } → bulkRegisterKis(user, body)
    BC->>BS: bulkRegisterKis(user, body)
    Note over BS,DB: @Transactional()
    BS->>BS: resetImportAccount(userId, KOREA_INVESTMENT, accountId?)
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>AW: resolve(userId, securityCompany, accountId?)
    alt accountId 있음
        AW->>ARd: getOwned(userId, accountId)
        ARd->>AR: findOneBy({ userId, id })
        AR->>DB: SELECT account WHERE userId = ? AND id = ?
        alt 내 계좌 아님
            ARd-->>C: 404 존재하지 않는 계좌입니다.
        end
        alt 계좌 증권사 ≠ securityCompany
            AW-->>C: 400 계좌의 증권사가 입력한 증권사와 다릅니다.
        end
    else accountId 없음
        AW->>ARd: findByUser(userId, securityCompany)
        ARd->>AR: find(where userId·securityCompany, order id ASC)
        AR->>DB: SELECT account WHERE userId = ? AND securityCompany = ?
        opt 그 증권사 계좌 없음
            AW->>AW: create(userId, securityCompany, NORMAL)
            AW->>AR: findOne(where userId, order id DESC) 후 save(id = max + 1)
            AR->>DB: SELECT max id, INSERT account
        end
    end
    AW-->>BS: Account
    BS->>PW: removeByAccount(userId, account.id)
    PW->>PDBR: delete({ userId, accountId })
    PDBR->>DB: DELETE FROM purchase_date_balance WHERE userId = ? AND accountId = ? (매도분 포함)
    PW->>UBR: delete({ userId, accountId })
    UBR->>DB: DELETE FROM user_balance WHERE userId = ? AND accountId = ?
    PW-->>BS: deletedCount
    BS->>BS: symbolOf: OVERSEAS면 fromKisOverseasSymbol (BRK/B → BRK.B)
    BS->>SR: findBy({ symbol: In(symbols) })
    SR->>DB: SELECT security WHERE symbol IN (...)
    SR-->>BS: candidates
    loop transactionList
        alt side가 BUY·SELL이 아님
            BS->>BS: skipped에 매매 구분 없음
        else kisSecurityOf(execution, symbol, candidates) 없음 (symbol·currency, 겹치면 거래소로)
            BS->>BS: skipped에 종목을 찾을 수 없음
        else hasTradeAmount 거짓 (수량, 매수는 단가도 0보다 커야 함)
            BS->>BS: skipped에 수량 또는 단가 없음
        else BUY
            BS->>BS: buys (date = orderDate, exchangeRate null)
        else SELL
            BS->>BS: sells (date = orderDate)
        end
    end
    BS->>BS: saveImportedTrades(userId, accountId, buys, sells)
    loop 매수 (date 오름차순, 같은 날은 입력 순서)
        BS->>PRR: resolveForSave(currency, null(주문일 환율 폴백), date)
        alt KRW 종목
            PRR-->>BS: null
        else null(주문일 환율 폴백) 있음
            PRR-->>BS: truncateRate(입력값)
        else 입력 없음
            PRR->>ERR: findUsdOnOrBefore(date)
            ERR->>DERR: findOne(where currency USD·date ≤ date, order date DESC)
            DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD AND date ≤ ? ORDER BY date DESC LIMIT 1
            ERR-->>PRR: DailyExchangeRate 또는 null
            PRR-->>BS: truncateRate(closingRate) 또는 null
        end
        BS->>PW: append({ userId, accountId, securityId, purchaseDate, amount, price, saleDate, exchangeRate })
        PW->>PW: ensureUserBalance(userId, accountId, securityId)
        PW->>UBR: existsBy({ userId, accountId, securityId })
        UBR->>DB: SELECT 1 FROM user_balance WHERE ...
        opt 보유 종목 행 없음
            PW->>UBR: save(create(...))
            UBR->>DB: INSERT user_balance
        end
        PW->>PW: saveWithNextSequence(purchase)
        PW->>PDBR: findOne(where userId·securityId·purchaseDate, order sequence DESC)
        PDBR->>DB: SELECT purchase_date_balance ... ORDER BY sequence DESC LIMIT 1
        PW->>PDBR: save(create({ ...purchase, sequence: max + 1 }))
        PDBR->>DB: INSERT purchase_date_balance
        PW-->>BS: PurchaseDateBalance
    end
    loop 매도 (date 오름차순)
        BS->>PW: sellLifo(userId, accountId, security.id, 수량, date, currency, splits, 매도가·환율·종류)
        Note over PW,DB: POST /balance/sale/bulk의 sellLifo와 같은 흐름 (보유 부족이면 400, 전체 롤백)
    end
    BS-->>BC: BulkRegisterBalanceKisResponse
    BC-->>C: 201 BulkRegisterBalanceKisResponse
```

## POST /balance/kiwoom

키움증권 매매 거래내역(계좌 하나)으로 그 계좌의 잔고를 다시 만든다(한 트랜잭션). 흐름은 `POST /balance/kis`와 같고, 종목은 `isinCode`로 찾고 거래일은 `executionDate`(없으면 `tradeDate`)다. 키움 API를 호출하지 않는다.

- 인증: JWT(Bearer)
- 입력: body `bulkRegisterBalanceKiwoomSchema` (`accountId?`, `accountNo?`, `transactionList[]` 1건 이상)
- 응답: 201 `BulkRegisterBalanceKiwoomResponse` (`accountId`, `deletedCount`, `boughtCount`, `soldCount`, `skipped[]`)
- 예외: 계좌 404/400, LIFO 매도 시 보유 부족 400(전체 롤백)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant ARd as AccountReader
    participant UR as UserRepository
    participant AR as AccountRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant UBR as UserBalanceRepository
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant PRR as PurchaseRateReader
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: POST /balance/kiwoom { accountId?, accountNo?, transactionList } → bulkRegisterKiwoom(user, body)
    BC->>BS: bulkRegisterKiwoom(user, body)
    Note over BS,DB: @Transactional()
    BS->>BS: resetImportAccount(userId, KIWOOM, accountId?)
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>AW: resolve(userId, securityCompany, accountId?)
    alt accountId 있음
        AW->>ARd: getOwned(userId, accountId)
        ARd->>AR: findOneBy({ userId, id })
        AR->>DB: SELECT account WHERE userId = ? AND id = ?
        alt 내 계좌 아님
            ARd-->>C: 404 존재하지 않는 계좌입니다.
        end
        alt 계좌 증권사 ≠ securityCompany
            AW-->>C: 400 계좌의 증권사가 입력한 증권사와 다릅니다.
        end
    else accountId 없음
        AW->>ARd: findByUser(userId, securityCompany)
        ARd->>AR: find(where userId·securityCompany, order id ASC)
        AR->>DB: SELECT account WHERE userId = ? AND securityCompany = ?
        opt 그 증권사 계좌 없음
            AW->>AW: create(userId, securityCompany, NORMAL)
            AW->>AR: findOne(where userId, order id DESC) 후 save(id = max + 1)
            AR->>DB: SELECT max id, INSERT account
        end
    end
    AW-->>BS: Account
    BS->>PW: removeByAccount(userId, account.id)
    PW->>PDBR: delete({ userId, accountId })
    PDBR->>DB: DELETE FROM purchase_date_balance WHERE userId = ? AND accountId = ? (매도분 포함)
    PW->>UBR: delete({ userId, accountId })
    UBR->>DB: DELETE FROM user_balance WHERE userId = ? AND accountId = ?
    PW-->>BS: deletedCount
    BS->>BS: securityMapOf(isinCode 목록)
    BS->>SRd: findByIds(isins)
    SRd->>SR: findBy({ id: In(...) })
    SR->>DB: SELECT security WHERE id IN (...)
    SRd-->>BS: Security[] → Map(id)
    loop transactionList
        BS->>BS: date = executionDate 또는 tradeDate
        alt side가 BUY·SELL이 아님
            BS->>BS: skipped에 매매 구분 없음
        else isinCode로 종목을 못 찾음
            BS->>BS: skipped에 종목을 찾을 수 없음
        else hasTradeAmount 거짓
            BS->>BS: skipped에 수량 또는 단가 없음
        else BUY
            BS->>BS: buys (exchangeRate null)
        else SELL
            BS->>BS: sells
        end
    end
    BS->>BS: saveImportedTrades(userId, accountId, buys, sells)
    loop 매수 (date 오름차순, 같은 날은 입력 순서)
        BS->>PRR: resolveForSave(currency, null(거래일 환율 폴백), date)
        alt KRW 종목
            PRR-->>BS: null
        else null(거래일 환율 폴백) 있음
            PRR-->>BS: truncateRate(입력값)
        else 입력 없음
            PRR->>ERR: findUsdOnOrBefore(date)
            ERR->>DERR: findOne(where currency USD·date ≤ date, order date DESC)
            DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD AND date ≤ ? ORDER BY date DESC LIMIT 1
            ERR-->>PRR: DailyExchangeRate 또는 null
            PRR-->>BS: truncateRate(closingRate) 또는 null
        end
        BS->>PW: append({ userId, accountId, securityId, purchaseDate, amount, price, saleDate, exchangeRate })
        PW->>PW: ensureUserBalance(userId, accountId, securityId)
        PW->>UBR: existsBy({ userId, accountId, securityId })
        UBR->>DB: SELECT 1 FROM user_balance WHERE ...
        opt 보유 종목 행 없음
            PW->>UBR: save(create(...))
            UBR->>DB: INSERT user_balance
        end
        PW->>PW: saveWithNextSequence(purchase)
        PW->>PDBR: findOne(where userId·securityId·purchaseDate, order sequence DESC)
        PDBR->>DB: SELECT purchase_date_balance ... ORDER BY sequence DESC LIMIT 1
        PW->>PDBR: save(create({ ...purchase, sequence: max + 1 }))
        PDBR->>DB: INSERT purchase_date_balance
        PW-->>BS: PurchaseDateBalance
    end
    loop 매도 (date 오름차순)
        BS->>PW: sellLifo(userId, accountId, security.id, 수량, date, currency, splits, 매도가·환율·종류)
        Note over PW,DB: POST /balance/sale/bulk의 sellLifo와 같은 흐름 (보유 부족이면 400, 전체 롤백)
    end
    BS-->>BC: BulkRegisterBalanceKiwoomResponse
    BC-->>C: 201 BulkRegisterBalanceKiwoomResponse
```

## GET /balance

통합잔고. 보유 종목별 수량·매입평균가·매입금액·평가금액(원화/외화)·수익률과 한국(KRW)·미국(USD)·전체 합계를 돌려준다. `accountId`를 주면 그 계좌 매수분만. 이 엔드포인트는 `SecurityRefresher` 갱신을 하지 않고 저장된 최신 종가·환율을 쓴다.

- 인증: JWT(Bearer)
- 입력: query `integratedBalanceSchema` (`accountId?`)
- 응답: 200 `IntegratedBalanceResponse` (`items[]: BalanceItemDto`, `krwTotal`, `usdTotal`, `total`, `exchangeRate`, `exchangeRateDate`)
- 예외: USD 매수분의 매수일 이전 환율 없음 404, 보유 USD 종목이 있는데 환율 없음 404, 종목 시세 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant UBR as UserBalanceRepository
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant PRR as PurchaseRateReader
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant DB as MySQL
    C->>BC: GET /balance?accountId → getIntegratedBalance(user, query)
    BC->>BS: getIntegratedBalance(user, query)
    BS->>UBR: find(where userId, relations security, order securityId)
    UBR->>DB: SELECT user_balance JOIN security WHERE userId = ?
    UBR-->>BS: UserBalance[]
    BS->>BS: uniqueBySecurity (계좌별 행 중 종목당 첫 행)
    BS->>BS: accountsOf(userId)
    BS->>ARd: findByUser(userId)
    ARd->>AR: find(where userId, order id)
    AR->>DB: SELECT account WHERE userId = ?
    ARd-->>BS: Account[] → Map(id)
    BS->>PDBR: find(where userId·saleDate IS NULL·accountId?)
    PDBR->>DB: SELECT purchase_date_balance WHERE userId = ? AND saleDate IS NULL (AND accountId = ?)
    PDBR-->>BS: 미매도 매수분
    BS->>BS: 종목별 amount 합, cost 합(amount × price)
    BS->>BS: heldBalances = 미매도 매수분이 있는 종목만 (전량 매도 종목 제외)
    loop USD 종목의 매수분
        BS->>PRR: getRate(purchase, rateCache)
        alt 매수분에 저장된 exchangeRate 있음
            PRR-->>BS: purchase.exchangeRate
        else 없음
            PRR->>ERR: findUsdOnOrBefore(purchaseDate, rateCache)
            opt 캐시에 없는 날짜
                ERR->>DERR: findOne(where currency USD·date ≤ purchaseDate, order date DESC)
                DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
            end
            ERR-->>PRR: DailyExchangeRate 또는 null
            alt 환율 없음
                PRR-->>C: 404 매수일 이전의 USD 환율 정보가 없습니다.
            end
            PRR-->>BS: closingRate
        end
        BS->>BS: krwCost += amount × price × 환율
    end
    opt 보유 USD 종목 있음
        BS->>ERR: findLatestUsd()
        ERR->>DERR: findOne(where currency USD, order date DESC)
        DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD ORDER BY date DESC LIMIT 1
        alt 환율 없음
            BS-->>C: 404 USD 환율 정보가 없습니다.
        end
    end
    loop heldBalances
        BS->>DPR: findLatest(securityId)
        DPR->>DSR: findOne(where id, order date DESC)
        DSR->>DB: SELECT daily_security WHERE id = ? ORDER BY date DESC LIMIT 1
        alt 시세 없음
            BS-->>C: 404 종목명의 시세가 없습니다.
        end
        BS->>BS: toBalanceItem(security, amount, cost, krwCost, closingPrice, 최신 환율, accountAmountsOf(...))
        Note over BS: 평균가 = cost ÷ amount, 평가 = 종가 × amount (USD는 × 최신 환율), returnRate(cost, 평가)
    end
    BS->>BS: krwTotal·usdTotal·total = 종목별 버림 값의 합, returnRate
    BS-->>BC: IntegratedBalanceResponse
    BC-->>C: 200 IntegratedBalanceResponse
```

## GET /balance/purchases

종목 하나의 매수 내역을 매수일 최신순(같은 날은 sequence 역순)으로 돌려준다. 매도한 매수분도 `saleDate`와 함께 포함한다. USD 종목은 저장된 구매 환율, 없으면 매수일 이전 최근 USD 환율을 붙인다.

- 인증: JWT(Bearer)
- 입력: query `purchaseHistorySchema` (`securityId`, `accountId?`)
- 응답: 200 `PurchaseHistoryResponse` (`security`, `amount`: 미매도 합계, `accountAmounts[]`, `items[]: PurchaseHistoryItemDto`)
- 예외: 종목 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant SR as SecurityRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: GET /balance/purchases?securityId&accountId → getPurchases(user, query)
    BC->>BS: getPurchases(user, query)
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    end
    BS->>PDBR: find(where userId·securityId·accountId?, order purchaseDate DESC·sequence DESC)
    PDBR->>DB: SELECT purchase_date_balance WHERE userId = ? AND securityId = ? (AND accountId = ?)
    PDBR-->>BS: 매수분 (매도분 포함)
    BS->>BS: accountsOf(userId)
    BS->>ARd: findByUser(userId)
    ARd->>AR: find(where userId)
    AR->>DB: SELECT account WHERE userId = ?
    ARd-->>BS: Account[] → Map(id)
    loop 매수분마다
        opt USD 종목
            alt 저장된 exchangeRate 있음
                BS->>BS: exchangeRate = 저장값, exchangeRateDate = null
            else 없음
                BS->>ERR: findUsdOnOrBefore(purchaseDate, 캐시)
                ERR->>DERR: findOne(where currency USD·date ≤, order date DESC) (캐시에 없을 때)
                DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
                ERR-->>BS: DailyExchangeRate 또는 null (없으면 둘 다 null)
            end
        end
        opt 매매로 매도한 행
            BS->>BS: SaleReader.findSale(저장 매도가, 없으면 매도일 이전 최근 종가), USD면 findUsdRate(저장 환율, 없으면 매도일 이전 최근 환율)
            BS->>BS: 매매손익 = 매도금액 − 원금 (종목 통화·원화)
        end
        BS->>BS: item (가격 소수 2자리 버림, 원금, 계좌 증권사·타입)
    end
    BS->>BS: amount = 미매도 매수분 합, accountAmountsOf(미매도, accounts, currency)
    BS-->>BC: PurchaseHistoryResponse
    BC-->>C: 200 PurchaseHistoryResponse
```

## PATCH /balance/purchases

매수분 하나(종목·매수일·sequence)의 구매 환율을 바꾼다. USD 종목만 되고, `null`이면 저장 환율을 지운다(조회 때 매수일 환율로 계산). 매도된 행도 수정할 수 있다.

- 인증: JWT(Bearer)
- 입력: body `updateExchangeRateSchema` (`securityId`, `purchaseDate`, `sequence`, `exchangeRate`: 양수 문자열 또는 null)
- 응답: 200 `PurchaseBalanceResponse`
- 예외: 매수분 없음 404, 종목 없음 404, KRW 종목 400

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant SR as SecurityRepository
    participant PW as PurchaseWriter
    participant DB as MySQL
    C->>BC: PATCH /balance/purchases { securityId, purchaseDate, sequence, exchangeRate } → updateExchangeRate(user, body)
    BC->>BS: updateExchangeRate(user, body)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>PDBR: findOneBy({ userId, securityId, purchaseDate, sequence })
    PDBR->>DB: SELECT purchase_date_balance WHERE ...
    alt 매수분 없음
        BS-->>C: 404 수정할 매수 내역이 없습니다.
    end
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    else KRW 종목
        BS-->>C: 400 원화 종목은 구매 환율을 저장하지 않습니다.
    end
    BS->>BS: exchangeRate = null 또는 truncateRate(입력값)
    BS->>PW: update(purchase)
    PW->>PDBR: save(purchase)
    PDBR->>DB: UPDATE purchase_date_balance SET exchangeRate = ?
    PW-->>BS: PurchaseDateBalance
    BS->>BS: toPurchaseBalanceResponse(purchase)
    BS-->>BC: PurchaseBalanceResponse
    BC-->>C: 200 PurchaseBalanceResponse
```

## PATCH /balance/purchases/sale

매도된 매수분 하나(종목·매수일·sequence)의 매도가·매도 환율을 바꾼다. `salePrice`가 `null`이면 매도가를 지우고 조회 때 매도일 종가로 추정한다.

- 인증: JWT(Bearer)
- 입력: body `updateSaleSchema` (`securityId`, `purchaseDate`, `sequence`, `salePrice`: 양수 문자열 또는 null, `saleExchangeRate?`: 양수 문자열 또는 null, 생략하면 유지)
- 응답: 200 `PurchaseBalanceResponse`
- 예외: 매수분 없음 404, 종목 없음 404, 미매도 400, 출고 처리된 행 400

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant SR as SecurityRepository
    participant PW as PurchaseWriter
    participant DB as MySQL
    C->>BC: PATCH /balance/purchases/sale { securityId, purchaseDate, sequence, salePrice, saleExchangeRate? } → updateSale(user, body)
    BC->>BS: updateSale(user, body)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>PDBR: findOneBy({ userId, securityId, purchaseDate, sequence })
    PDBR->>DB: SELECT purchase_date_balance WHERE ...
    alt 매수분 없음
        BS-->>C: 404 수정할 매도 내역이 없습니다.
    else 미매도 행
        BS-->>C: 400 매도하지 않은 매수분입니다.
    else 출고 행 (saleKind TRANSFER_OUT)
        BS-->>C: 400 출고한 매수분에는 매도가가 없습니다.
    end
    BS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    alt 종목 없음
        BS-->>C: 404 존재하지 않는 종목입니다.
    end
    BS->>BS: salePrice = 통화 자릿수로 버림 또는 null, saleExchangeRate = 생략이면 유지, 아니면 truncateRate 또는 null (KRW는 항상 null)
    BS->>PW: update(purchase)
    PW->>PDBR: save(purchase)
    PDBR->>DB: UPDATE purchase_date_balance SET salePrice = ?, saleExchangeRate = ?
    PW-->>BS: PurchaseDateBalance
    BS->>BS: toPurchaseBalanceResponse(purchase)
    BS-->>BC: PurchaseBalanceResponse
    BC-->>C: 200 PurchaseBalanceResponse
```

## PATCH /balance/purchases/account

매수분 하나를 내 다른 계좌로 옮긴다(타사 이전 등). 매도된 행도 옮길 수 있고, 그 행 하나만 바꾼다(합치거나 나누지 않음, sequence 그대로). 옮길 계좌의 증권사는 확인하지 않는다.

- 인증: JWT(Bearer)
- 입력: body `updatePurchaseAccountSchema` (`securityId`, `purchaseDate`, `sequence`, `accountId`)
- 응답: 200 `PurchaseBalanceResponse`
- 예외: 매수분 없음 404, 내 계좌 아님 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant PW as PurchaseWriter
    participant UBR as UserBalanceRepository
    participant DB as MySQL
    C->>BC: PATCH /balance/purchases/account { securityId, purchaseDate, sequence, accountId } → updatePurchaseAccount(user, body)
    BC->>BS: updatePurchaseAccount(user, body)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>PDBR: findOneBy({ userId, securityId, purchaseDate, sequence })
    PDBR->>DB: SELECT purchase_date_balance WHERE ...
    alt 매수분 없음
        BS-->>C: 404 수정할 매수 내역이 없습니다.
    end
    BS->>ARd: getOwned(userId, accountId)
    ARd->>AR: findOneBy({ userId, id })
    AR->>DB: SELECT account WHERE userId = ? AND id = ?
    alt 내 계좌 아님
        ARd-->>C: 404 존재하지 않는 계좌입니다.
    end
    BS->>PW: moveAccount(purchase, account.id)
    alt 이미 그 계좌
        PW-->>BS: purchase (변경 없음)
    else 다른 계좌
        PW->>PW: ensureUserBalance(userId, 새 accountId, securityId)
        PW->>UBR: existsBy, 없으면 save
        UBR->>DB: SELECT 1 / INSERT user_balance
        PW->>PDBR: update(원래 PK, { accountId }) (PK라 save 대신 update)
        PDBR->>DB: UPDATE purchase_date_balance SET accountId = ? WHERE 원래 PK
        PW->>PW: removeEmptyUserBalance(userId, 원래 accountId, securityId)
        PW->>PDBR: existsBy({ userId, accountId: 원래, securityId })
        PDBR->>DB: SELECT 1 FROM purchase_date_balance WHERE ...
        opt 원래 계좌에 그 종목 매수분이 없음
            PW->>UBR: delete({ userId, accountId: 원래, securityId })
            UBR->>DB: DELETE FROM user_balance WHERE ...
        end
        PW-->>BS: purchase (accountId 변경)
    end
    BS->>BS: toPurchaseBalanceResponse(purchase)
    BS-->>BC: PurchaseBalanceResponse
    BC-->>C: 200 PurchaseBalanceResponse
```

## DELETE /balance/purchases

잘못 등록한 매수분 하나(종목·매수일·sequence)를 지운다. 매도된 행도 지울 수 있다. 그 계좌에 그 종목 매수분이 남지 않으면 `UserBalance`도 지운다. 다른 매수분의 sequence는 다시 매기지 않는다.

- 인증: JWT(Bearer)
- 입력: query `deletePurchaseSchema` (`securityId`, `purchaseDate`, `sequence`: 양의 정수로 변환)
- 응답: 204 No Content
- 예외: 매수분 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant BS as BalanceService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant PW as PurchaseWriter
    participant PDBR as PurchaseDateBalanceRepository
    participant UBR as UserBalanceRepository
    participant DB as MySQL
    C->>BC: DELETE /balance/purchases?securityId&purchaseDate&sequence → deletePurchase(user, query)
    BC->>BS: deletePurchase(user, query)
    Note over BS,DB: @Transactional()
    BS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    BS->>PW: remove({ userId, securityId, purchaseDate, sequence })
    PW->>PDBR: findOneBy(key)
    PDBR->>DB: SELECT purchase_date_balance WHERE ...
    alt 없음
        PW-->>BS: false
        BS-->>C: 404 삭제할 매수 내역이 없습니다.
    else 있음
        PW->>PDBR: delete({ ...key, accountId })
        PDBR->>DB: DELETE FROM purchase_date_balance WHERE ...
        PW->>PW: removeEmptyUserBalance(userId, accountId, securityId)
        PW->>PDBR: existsBy({ userId, accountId, securityId })
        PDBR->>DB: SELECT 1 FROM purchase_date_balance WHERE ...
        opt 남은 매수분 없음
            PW->>UBR: delete({ userId, accountId, securityId })
            UBR->>DB: DELETE FROM user_balance WHERE ...
        end
        PW-->>BS: true
    end
    BS-->>BC: void
    BC-->>C: 204 No Content
```

## GET /balance/dividends

배당금 내역. 보유했던 종목의 현금배당 중 지급일이 [`from`, `to`]인 것에 대해 배당락일 기준 받을 수량 × 주당 배당금을 계산하고, 세후 금액(일반 계좌만 과세, 비과세 지정 반영)과 USD 원화 환산(지급일 환율)을 붙인다. 지급분은 월별로, 오늘 뒤 지급 예정분은 `scheduled`로 따로 돌려준다. 계산은 `DividendHistoryCalculator`가 하며, 이 다이어그램이 그 자세한 흐름이다.

- 인증: JWT(Bearer)
- 입력: query `dividendHistorySchema` (`from?`, `to?`, `accountId?`, `from ≤ to`)
- 응답: 200 `DividendHistoryResponse` (`from`: 입력 또는 null, `to`: 입력 또는 오늘, `total`, `months[]`, `scheduled`)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant DHS as DividendHistoryService
    participant DHC as DividendHistoryCalculator
    participant PR as PurchaseReader
    participant PDBR as PurchaseDateBalanceRepository
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant RF as SecurityRefresher
    participant DR as DividendRepository
    participant TFRd as TaxFreeDividendReader
    participant TFR as TaxFreeDividendRepository
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: GET /balance/dividends?from&to&accountId → getDividendHistory(user, query)
    BC->>DHS: getDividendHistory(user, query)
    DHS->>DHC: calculate(user, { from?, to?, accountId? })
    alt purchases 인자 없음 (GET /balance/dividends)
        DHC->>PR: findByUser(userId, accountId?)
        PR->>PDBR: find(where userId·accountId?)
        PDBR->>DB: SELECT purchase_date_balance WHERE userId = ? (AND accountId = ?) (매도분 포함)
        PR-->>DHC: 매수분
    else 호출한 쪽이 purchases를 넘김 (GET /balance/returns, /balance/monthly)
        DHC->>DHC: 넘겨받은 findByUser(userId, accountId?) 결과를 그대로 씀 (다시 조회 안 함)
    end
    DHC->>DHC: 매수분 → 종목별 Map
    alt 매수분 없음
        DHC-->>DHS: 빈 응답 (total 0, months [], scheduled 비어 있음)
    else 있음
        DHC->>ARd: findByUser(userId)
        ARd->>AR: find(where userId)
        AR->>DB: SELECT account WHERE userId = ?
        ARd-->>DHC: Account[] → 과세 계좌 id (isTaxedAccount, NORMAL만)
        DHC->>SRd: findSupportedByIds(securityIds)
        SRd->>SR: findBy({ id: In(...) })
        SR->>DB: SELECT security WHERE id IN (...)
        SRd-->>DHC: KRW·USD 종목만, ISIN 순
        loop 종목마다 (순서대로)
            opt needsRefresh (미매도분 있음 또는 마지막 매도일이 1년 이내)
                DHC->>RF: refresh(security) (daily-security.md 참고)
            end
        end
        DHC->>DHC: paymentDate = dateRangeFilter(from, to)
        DHC->>DR: find(where id IN·type MONEY·paymentDate 범위, order paymentDate·id)
        DR->>DB: SELECT dividend WHERE id IN (...) AND type = MONEY (AND paymentDate 범위)
        DR-->>DHC: Dividend[]
        DHC->>TFRd: findBySecurityIds(배당 종목 ids)
        TFRd->>TFR: find(where id IN) (목록이 비면 조회 안 함)
        TFR->>DB: SELECT tax_free_dividend WHERE id IN (...)
        TFRd-->>DHC: TaxFreeDividend[] → 종목별 묶음
        loop 배당마다
            DHC->>DHC: isEntitled: 배당락일 있으면 매수일이 락일 전이고 미매도 또는 매도일 ≥ 락일, 없으면 기준일 보유
            DHC->>DHC: dividendPayout: USD는 계좌별 금액 0.01달러 미만 계좌 제외
            alt 받을 수량 0
                DHC->>DHC: 건너뜀
            else 수량 있음
                DHC->>DHC: amount = 주당 배당 × 수량 (통화별 버림)
                DHC->>DHC: taxFree = isTaxFree(비과세 기간, noticeDate)
                DHC->>DHC: taxAmount = dividendTax(주당 × 일반 계좌 수량, KRW 15.4% 또는 USD 15%), 비과세면 0
                DHC->>DHC: afterTaxAmount = amount − taxAmount
                opt USD
                    DHC->>ERR: findUsdOnOrBefore(paymentDate, rateCache)
                    ERR->>DERR: findOne(where currency USD·date ≤ paymentDate, order date DESC) (캐시에 없을 때)
                    DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
                    ERR-->>DHC: 환율 또는 null (null이면 krwAmount·afterTaxKrwAmount null)
                end
                DHC->>DHC: DividendItemDto
            end
        end
        DHC->>DHC: 지급일 ≤ 오늘은 지급월별 months와 total, 지급일이 오늘 뒤면 scheduled
        DHC->>DHC: summarize (응답 값의 합)
        DHC-->>DHS: DividendHistoryResponse
    end
    DHS-->>BC: DividendHistoryResponse
    BC-->>C: 200 DividendHistoryResponse
```

## GET /balance/dividend-metrics

현재 보유 종목의 배당 지표(세전). 종목마다 최근 12개월·직전 12개월 주당 현금배당, 예상 연배당, YOC(원금 대비), 현재 배당률(최근 종가 대비), 배당 성장률을 계산하고 합계를 낸다. 종목마다 배당·시세를 먼저 갱신한다.

- 인증: JWT(Bearer)
- 입력: query `dividendMetricsSchema` (`accountId?`)
- 응답: 200 `DividendMetricsResponse` (`date`, `exchangeRate`, `exchangeRateDate`, `items[]: DividendMetricsItemDto`, `total`)
- 예외: 보유 USD 종목이 있는데 오늘 이전 환율 없음 404, USD 매수분의 매수일 이전 환율 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant DMS as DividendMetricsService
    participant PR as PurchaseReader
    participant PDBR as PurchaseDateBalanceRepository
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant RF as SecurityRefresher
    participant DR as DividendRepository
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant PRR as PurchaseRateReader
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant DB as MySQL
    C->>BC: GET /balance/dividend-metrics?accountId → getDividendMetrics(user, query)
    BC->>DMS: getDividendMetrics(user, query)
    DMS->>DMS: today = todayInSeoul(), trailingFrom = 오늘 − 1년, previousFrom = 오늘 − 2년
    DMS->>PR: findByUser(userId, accountId?)
    PR->>PDBR: find(where userId·accountId?)
    PDBR->>DB: SELECT purchase_date_balance WHERE userId = ?
    PR-->>DMS: 매수분 → 미매도이고 매수일 ≤ 오늘인 것만, 종목별 Map
    DMS->>SRd: findSupportedByIds(종목 ids)
    SRd->>SR: findBy({ id: In(...) })
    SR->>DB: SELECT security WHERE id IN (...)
    SRd-->>DMS: KRW·USD 종목, ISIN 순
    loop 종목마다 (순서대로)
        DMS->>RF: refresh(security) (daily-security.md 참고)
    end
    opt 종목 있음
        DMS->>DR: DividendReader.findCashPaidBetween: find(where id IN·type MONEY·paymentDate BETWEEN previousFrom + 1일 ~ 오늘)
        DR->>DB: SELECT dividend WHERE ... ORDER BY paymentDate, id
        DR-->>DMS: 최근 24개월 현금배당
    end
    opt USD 종목 있음
        DMS->>ERR: findUsdOnOrBefore(today)
        ERR->>DERR: findOne(where currency USD·date ≤ 오늘, order date DESC)
        DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
        alt 환율 없음
            DMS-->>C: 404 오늘 이전의 USD 환율 정보가 없습니다.
        end
    end
    loop 종목마다 evaluate(security, 보유분, 그 종목 배당, context)
        loop 보유 매수분
            DMS->>DMS: quantity += amount, cost = amount × price
            opt USD
            DMS->>PRR: getRate(purchase, rateCache)
            alt 매수분에 저장된 exchangeRate 있음
                PRR-->>DMS: purchase.exchangeRate
            else 없음
                PRR->>ERR: findUsdOnOrBefore(purchaseDate, rateCache)
                opt 캐시에 없는 날짜
                    ERR->>DERR: findOne(where currency USD·date ≤ purchaseDate, order date DESC)
                    DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
                end
                ERR-->>PRR: DailyExchangeRate 또는 null
                alt 환율 없음
                    PRR-->>C: 404 매수일 이전의 USD 환율 정보가 없습니다.
                end
                PRR-->>DMS: closingRate
            end
            end
        end
        DMS->>DMS: 배당을 trailing(지급일이 trailingFrom 뒤)·previous로 나눠 합과 횟수
        DMS->>DMS: growthRate(security, previousFrom, 합·횟수)
        alt previous 합이 0
            DMS->>DMS: rate null, basis TOTAL
        else KRW이고 직전 횟수가 0보다 크고 최근 횟수보다 적음
            DMS->>DR: existsBy(id·type MONEY·paymentDate ≤ previousFrom)
            DR->>DB: SELECT 1 FROM dividend WHERE ... LIMIT 1
            alt 더 이전 배당 없음 (상장 1년 남짓)
                DMS->>DMS: 회당 평균끼리 비교, basis PER_PAYMENT
            else 있음
                DMS->>DMS: 합끼리 비교, basis TOTAL
            end
        else 그 밖
            DMS->>DMS: 합끼리 비교, basis TOTAL
        end
        DMS->>DMS: annual = trailing × 수량, krwAnnual (USD는 × endRate)
        DMS->>DPR: findLatestOnOrBefore(id, priceLookupDate(currency, today))
        DPR->>DSR: findOne(where id·date ≤, order date DESC)
        DSR->>DB: SELECT daily_security ... LIMIT 1
        DPR-->>DMS: 종가 또는 null (null이면 평가금액·현재 배당률 null)
        DMS->>DMS: yieldOnCost = percentOf(krwAnnual, 원화 원금), currentYield = percentOf(trailing, 종가)
    end
    DMS->>DMS: total = 종목별 값의 합 (시세 있는 종목만으로 currentYield)
    DMS-->>BC: DividendMetricsResponse
    BC-->>C: 200 DividendMetricsResponse
```

## GET /balance/dividend-forecast

이번 달 1일부터 달력으로 12개월의 배당. 오늘까지 지급된 배당은 배당 내역 그대로(PAID), 내일부터 공시된 배당은 확정, 나머지 회차는 지난 지급 기록으로 추정해 월별로 묶는다. 추정 규칙은 [docs/api/dividends.md](../api/dividends.md)에 있다.

- 인증: JWT(Bearer)
- 입력: query `dividendForecastSchema` (`accountId?`)
- 응답: 200 `DividendForecastResponse` (`from`, `to`, `fromDate`, `toDate`, `months[12]`, `total`, `afterTaxMonthlyAverage`, `excludedSecurities`)
- 예외: USD 배당을 환산할 환율 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant DFS as DividendForecastService
    participant DFC as DividendForecastCalculator
    participant DHC as DividendHistoryCalculator
    participant RF as SecurityRefresher
    participant DB as MySQL
    C->>BC: GET /balance/dividend-forecast?accountId → getDividendForecast(user, query)
    BC->>DFS: getDividendForecast(user, query)
    DFS->>DFC: calculate(user, { today, to: forecastEnd(today), accountId })
    DFC->>DB: PurchaseReader.findByUser: SELECT purchase_date_balance WHERE userId = ?
    DFC->>DB: SecurityReader.findSupportedByIds: 보유 중이거나 매도 후 1년 이내인 종목
    loop 종목마다 (순서대로)
        DFC->>RF: refresh(security) (daily-security.md 참고)
    end
    DFC->>DB: DividendReader.findCashPaidBetween: 3년 전 ~ 11개월 뒤 말일 현금배당
    DFC->>DB: StockSplitReader·TaxFreeDividendReader.findBySecurityIds, AccountReader.findByUser
    opt USD 종목 있음
        DFC->>DB: ExchangeRateReader.findUsdOnOrBefore(today)
    end
    loop 종목마다
        DFC->>DFC: 확정: 지급일 > 오늘인 배당 × 배당락일 기준 권리 수량
        opt 지금 보유 중
            DFC->>DFC: 추정: projectDividends(특별배당 제외 지급 기록, today) × 현재 수량
        end
        DFC->>DFC: dividendPayout: 세전·세금·세후, 원화 환산, 계좌별 몫
    end
    DFC-->>DFS: { items, excluded }
    DFS->>DHC: calculate(user, { from: 이번 달 1일, to: today, accountId }, undefined, refresh = false)
    DHC-->>DFS: 이번 달 지급분 (GET /balance/dividends 참고)
    DFS->>DB: SecurityReader.findByIds: 지급분 종목의 심볼
    alt 원화 금액이 null인 항목 (USD 환율 없음)
        DFS-->>C: 404 배당 환산에 쓸 USD 환율 정보가 없습니다.
    end
    DFS->>DFS: 12개월로 묶고 합계·월평균 계산
    DFS-->>BC: DividendForecastResponse
    BC-->>C: 200 DividendForecastResponse
```

## GET /balance/returns

기간 총수익률. 종료일 보유분의 평가수익(평가금액 − 기준금액)에 기간 중 판 매수분의 매매손익과 기간 배당금을 더해 배당·매도 대금 전액 재투자 기준 실제 수익금·수익률을 낸다. 기준금액은 시작일 전 매수분이면 시작일 전날 종가 × 수량, 기간 중 매수분이면 원금이다. 배당은 `DividendHistoryCalculator`로 처음부터 `to`까지 한 번 계산해 기간 배당금과 세후 배당 누계로 나눈다.

- 인증: JWT(Bearer)
- 입력: query `periodReturnSchema` (`from?`, `to?`, `accountId?`, `from ≤ to`). `from` 생략 = 처음부터, `to` 생략 = 오늘
- 응답: 200 `PeriodReturnResponse` (`from`, `to`, `exchangeRate`, `startExchangeRate` 등, `evaluation`, `dividend`, `total`)
- 예외: 종료일 이전 USD 환율 없음 404, USD 매수분의 매수일 이전 환율 없음 404, 종료일 이전 시세 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant PRS as PeriodReturnService
    participant PR as PurchaseReader
    participant PDBR as PurchaseDateBalanceRepository
    participant DHC as DividendHistoryCalculator
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant PRR as PurchaseRateReader
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant DB as MySQL
    C->>BC: GET /balance/returns?from&to&accountId → getPeriodReturn(user, query)
    BC->>PRS: getPeriodReturn(user, query)
    PRS->>PRS: from = 입력 또는 null, to = 입력 또는 todayInSeoul()
    PRS->>PR: findByUser(userId, accountId?)
    PR->>PDBR: find(where userId·accountId?)
    PDBR->>DB: SELECT purchase_date_balance WHERE userId = ?
    PR-->>PRS: 매수분 → isHeldOn(purchase, to)인 것과 기간 중 판 매매 행(isTradeSale, from ≤ 매도일 ≤ to)을 각각 종목별 Map
    PRS->>DHC: calculate(user, { to, accountId }, purchases)
    Note over DHC,DB: GET /balance/dividends의 calculate 흐름 (보유했던 종목 refresh 포함, from 없이 처음부터 to까지). 매수분은 넘겨받은 목록을 써서 다시 조회하지 않음
    DHC-->>PRS: DividendHistoryResponse
    PRS->>PRS: months의 지급분으로 종목별 세후 배당 누계(처음부터)와 기간 배당금(지급일 ≥ from) 합산
    PRS->>SRd: findSupportedByIds(보유 종목 ∪ 기간 배당 종목 ∪ 기간 중 판 종목)
    SRd->>SR: findBy({ id: In(...) })
    SR->>DB: SELECT security WHERE id IN (...)
    SRd-->>PRS: targets (KRW·USD, ISIN 순)
    opt 종료일 보유 USD 종목 있음
        PRS->>ERR: findUsdOnOrBefore(to, rateCache)
        ERR->>DERR: findOne(where currency USD·date ≤ to, order date DESC)
        DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
        alt 환율 없음
            PRS-->>C: 404 종료일 이전의 USD 환율 정보가 없습니다.
        end
    end
    opt from 있음 그리고 시작일 전에 산 USD 보유분·매도분 있음
        PRS->>ERR: findUsdOnOrBefore(from − 1일, rateCache)
        ERR->>DERR: findOne(...) (캐시에 없을 때)
        DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
        ERR-->>PRS: startRate 또는 null
    end
    loop targets마다 evaluate(security, 보유분, from·to, endRate, startRate)
        opt from 있음 그리고 시작일 전 매수분 있음
            PRS->>DPR: findLatestOnOrBefore(id, priceLookupDate(currency, from − 1일))
            DPR->>DSR: findOne(where id·date ≤, order date DESC)
            DSR->>DB: SELECT daily_security ... LIMIT 1
            DPR-->>PRS: startDaily 또는 null
        end
        loop 보유 매수분
            opt USD
            PRS->>PRR: getRate(purchase, rateCache)
            alt 매수분에 저장된 exchangeRate 있음
                PRR-->>PRS: purchase.exchangeRate
            else 없음
                PRR->>ERR: findUsdOnOrBefore(purchaseDate, rateCache)
                opt 캐시에 없는 날짜
                    ERR->>DERR: findOne(where currency USD·date ≤ purchaseDate, order date DESC)
                    DERR->>DB: SELECT daily_exchange_rate ... LIMIT 1
                end
                ERR-->>PRR: DailyExchangeRate 또는 null
                alt 환율 없음
                    PRR-->>C: 404 매수일 이전의 USD 환율 정보가 없습니다.
                end
                PRR-->>PRS: closingRate
            end
            end
            alt 시작일 전 매수, startDaily 있고 그 날짜 ≥ 매수일, USD면 startRate 있음
                PRS->>PRS: 기준금액 += 수량 × 시작 종가 (USD는 × startRate)
            else
                PRS->>PRS: 기준금액 += 원금, 기간 중 매수분이면 boughtBase += 원화 원금
            end
        end
        alt 수량 0
            PRS->>PRS: 모든 금액 0인 EvaluationItemDto
        else 수량 있음
            PRS->>DPR: findLatestOnOrBefore(id, priceLookupDate(currency, to))
            DPR->>DSR: findOne(where id·date ≤, order date DESC)
            DSR->>DB: SELECT daily_security ... LIMIT 1
            alt 시세 없음
                PRS-->>C: 404 종목명의 to 이전 시세가 없습니다.
            end
            PRS->>PRS: 평가금액 = 종가 × 수량 (USD는 × endRate), heldBase = 기준금액 − boughtBase, returnRate
        end
    end
    loop 기간 중 판 매수분
        PRS->>DB: SaleReader.findSale·findUsdRate (저장 매도가·환율, 없으면 매도일 이전 최근 종가·환율)
        PRS->>PRS: 매매손익 = 원화 매도금액 − 기준금액(위와 같은 규칙), 종가·환율이 없으면 missingSaleCount
    end
    PRS->>PRS: dividendItems (종목별 기간 배당 세전·세후)
    PRS->>PRS: totalItems = realReturnFields (realReturn 세전·세후, dividendFundedShares)
    PRS->>PRS: 합계 = 종목별 버림 값의 합
    PRS-->>BC: PeriodReturnResponse
    BC-->>C: 200 PeriodReturnResponse
```

## GET /balance/monthly

`from`~`to` 년월의 월말마다 원금·평가금액·누적 매매손익·누적배당금(세전·세후)과 배당·매도 대금 전액 재투자 기준 실제 수익을 돌려준다. 기준일은 그 달 말일(이번 달이면 오늘)이다. 시세·환율은 마지막 기준일까지 한 번에 읽어 메모리에서 찾는다.

- 인증: JWT(Bearer)
- 입력: query `monthlyBalanceSchema` (`from`, `to`: 필수 `YYYY-MM`, `from ≤ to`, `to`는 이번 달까지, 최대 120개월, `accountId?`)
- 응답: 200 `MonthlyBalanceResponse` (`from`, `to`, `months[]: MonthlyBalanceMonthDto` = `{ month, date, total, items[] }`)
- 예외: USD 매수분의 매수일 이전 환율 없음 404, 기준일 이전 시세 없음 404, 기준일 이전 USD 환율 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant MBS as MonthlyBalanceService
    participant PR as PurchaseReader
    participant PDBR as PurchaseDateBalanceRepository
    participant DHC as DividendHistoryCalculator
    participant SRd as SecurityReader
    participant SR as SecurityRepository
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant ERR as ExchangeRateReader
    participant DERR as DailyExchangeRateRepository
    participant DB as MySQL
    C->>BC: GET /balance/monthly?from&to&accountId → getMonthlyBalance(user, query)
    BC->>MBS: getMonthlyBalance(user, query)
    MBS->>MBS: monthsBetween(from, to) → 월마다 date = 말일과 오늘 중 이른 날, lastDate = 마지막 date
    MBS->>PR: findByUser(userId, accountId?)
    PR->>PDBR: find(where userId·accountId?)
    PDBR->>DB: SELECT purchase_date_balance WHERE userId = ?
    PR-->>MBS: 매수분 (userPurchases) → 계산용은 매수일 ≤ lastDate인 것만
    MBS->>DHC: calculate(user, { to: lastDate, accountId }, userPurchases)
    Note over DHC,DB: GET /balance/dividends의 calculate 흐름 (보유했던 종목 refresh 포함). 매수분은 거르기 전 목록을 넘겨받아 다시 조회하지 않음
    DHC-->>MBS: DividendHistoryResponse → months의 지급분 중 krwAmount가 있는 것
    MBS->>SRd: findSupportedByIds(매수 종목 ∪ 배당 종목)
    SRd->>SR: findBy({ id: In(...) })
    SR->>DB: SELECT security WHERE id IN (...)
    SRd-->>MBS: securities
    opt 종목 있음
        MBS->>DPR: findUpTo(ids, lastDate)
        DPR->>DSR: find(where id IN·date ≤ lastDate, order date ASC)
        DSR->>DB: SELECT daily_security WHERE id IN (...) AND date ≤ ?
        DPR-->>MBS: 시세 전부 → 종목별 목록
    end
    opt USD 종목 있음
        MBS->>ERR: findUsdUpTo(lastDate)
        ERR->>DERR: find(where currency USD·date ≤ lastDate, order date ASC)
        DERR->>DB: SELECT daily_exchange_rate WHERE currency = USD AND date ≤ ?
        ERR-->>MBS: 환율 전부
    end
    loop 매수분마다 원화 원금 (한 번만)
        alt KRW
            MBS->>MBS: amount × price
        else USD
            MBS->>MBS: 저장 환율 또는 latestOnOrBefore(환율, 매수일) (이진 탐색)
            alt 환율 없음
                MBS-->>C: 404 매수일 이전의 USD 환율 정보가 없습니다.
            end
        end
    end
    MBS->>MBS: 판 매매 행마다 매매손익 (저장 매도가·환율, 없으면 메모리의 매도일 이전 최근 종가·환율, 없으면 누락 건수)
    loop 월마다
        loop 종목마다
            MBS->>MBS: held = isHeldOn(p, date), paid = 지급일 ≤ date인 배당, sold = 매도일 ≤ date인 매매 행
            opt 보유분, 받은 배당, 판 매매 행 중 하나라도 있음
                MBS->>MBS: evaluate(security, held, 세전·세후 배당, date)
                opt 보유 수량이 0보다 큼
                    MBS->>MBS: latestOnOrBefore(시세, priceLookupDate(currency, date))
                    alt 시세 없음
                        MBS-->>C: 404 종목명의 priceDate 이전 시세가 없습니다.
                    end
                    opt USD
                        MBS->>MBS: latestOnOrBefore(환율, date)
                        alt 환율 없음
                            MBS-->>C: 404 date 이전의 USD 환율 정보가 없습니다.
                        end
                    end
                end
                MBS->>MBS: 원금·평가금액·누적배당금, 누적 매매손익, realReturn(원금, 평가, 배당, 세후 배당, 매매손익)
            end
        end
        MBS->>MBS: sumItems (월 합계)
    end
    MBS-->>BC: MonthlyBalanceResponse
    BC-->>C: 200 MonthlyBalanceResponse
```

## GET /balance/capital-gains

일반 계좌의 USD 종목 매도분으로 한 해(결제일 기준)의 해외주식 양도소득세를 추정한다. 취득가액은 계좌·종목별 선입선출로 다시 배정한다. 온라인 갱신은 하지 않는다. 계산 근거와 한계는 [docs/api/capital-gains.md](../api/capital-gains.md).

- 인증: JWT(Bearer)
- 입력: query `capitalGainsSchema` (`year?`: 2000~2100 정수, 생략 = 올해)
- 응답: 200 `CapitalGainsResponse` (`year`, `items[]`, `total`)
- 예외: 없음 (시세·환율이 없는 매도는 `missingSaleCount`로 알림)

```mermaid
sequenceDiagram
    participant C as Client
    participant BC as BalanceController
    participant CGS as CapitalGainsService
    participant ARd as AccountReader
    participant PR as PurchaseReader
    participant SRd as SecurityReader
    participant SSR as StockSplitReader
    participant SaR as SaleReader
    participant ERR as ExchangeRateReader
    participant DB as MySQL
    C->>BC: GET /balance/capital-gains?year → getCapitalGains(user, query)
    BC->>CGS: getCapitalGains(user, query)
    CGS->>ARd: findByUser(userId)
    ARd->>DB: SELECT account WHERE userId = ?
    CGS->>PR: findByUser(userId)
    PR->>DB: SELECT purchase_date_balance WHERE userId = ?
    CGS->>CGS: 일반 계좌 매수분만 종목별 Map
    CGS->>SRd: findSupportedByIds(종목 ids)
    SRd->>DB: SELECT security WHERE id IN (...)
    CGS->>SSR: findBySecurityIds(USD 종목 ids)
    SSR->>DB: SELECT stock_split WHERE id IN (...)
    Note over CGS,DB: 결제일 계산용 거래일을 TradingDayReader.findCalendar(US, KR)로 한 번씩 읽는다 (daily_security, market_holiday)
    loop 종목·계좌마다
        CGS->>CGS: matchFifo(매수분, splits)
        loop 매매로 매도한 행 중 결제일(usdSettlementDate)이 year인 것
            CGS->>SaR: findSale(저장 매도가, 없으면 매도일 이전 최근 종가)
            SaR->>DB: SELECT daily_security ... LIMIT 1 (저장 매도가가 없을 때)
            CGS->>ERR: findUsdOnOrBefore(매도·매수 결제일, 캐시)
            ERR->>DB: SELECT daily_exchange_rate ... LIMIT 1 (캐시에 없을 때)
            CGS->>CGS: 양도가액·취득가액(원), 매도가나 환율을 모르면 누락 건수
        end
    end
    CGS->>CGS: 종목별 합, 연간 합계에 capitalGainsTax(공제 250만원, 22%)
    CGS-->>BC: CapitalGainsResponse
    BC-->>C: 200 CapitalGainsResponse
```
