# DailySecurityController (`/daily-securities`)

`apps/api/src/security/restapi/daily-security.controller.ts` → `DailySecurityService` (`daily-security.service.ts`)

- 로그인 없이 호출할 수 있다.
- 종목마다 외부 API(KIS) 갱신을 일으키므로 `@Throttle(PRICE_THROTTLE)`: IP당 분당 30회.
- Guard 흐름(인증 실패 401·권한 없음 403·요청 제한 429)과 입력 검증(400)은 [README](./README.md#공통-요청-흐름)에 한 번만 적고, 다이어그램에는 그리지 않는다.
- 이 파일에 `SecurityRefresher.refresh`와 `KisClient` 토큰 처리의 자세한 흐름을 그린다. 다른 엔드포인트는 이 흐름을 `refresh(security)` 호출 하나로 표시한다.

## GET /daily-securities

ISIN(`securityId`, 완전일치)으로 종목의 일별 시가·종가·고가·저가를 날짜 오름차순으로 돌려준다. 읽기 전에 그 종목의 배당·분할·시세를 KIS에서 갱신한다(종목별 하루 한 번, 실패해도 저장분으로 응답).

- 인증: 없음
- 요청 제한: `PRICE_THROTTLE` (IP당 분당 30회)
- 입력: query `dailyPriceSchema` (`securityId`, `from?`, `to?`, `from ≤ to`)
- 응답: 200 `DailyPriceResponse` (`security`, `from`: 입력 또는 null, `to`: 입력 또는 오늘, `prices[]`(원주가), `splits[]`(오늘까지 적용된 분할))
- 예외: 종목 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant DC as DailySecurityController
    participant DS as DailySecurityService
    participant SR as SecurityRepository
    participant RF as SecurityRefresher
    participant SSR as SecuritySearchRepository
    participant DF as DividendFetcher
    participant PF as DailyPriceFetcher
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant DR as DividendRepository
    participant KC as KisClient
    participant KIS as KIS Open API
    participant DB as MySQL
    C->>DC: GET /daily-securities?securityId&from&to → getDailyPrices(query)
    DC->>DS: getDailyPrices(query)
    DS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    SR-->>DS: Security 또는 null
    alt 종목 없음
        DS-->>C: 404 종목을 찾을 수 없습니다.
    end
    DS->>RF: refresh(security)
    alt currency가 KRW·USD가 아님
        RF-->>DS: 바로 반환 (갱신 안 함)
    else 같은 종목 갱신이 진행 중 (inFlight Map)
        RF-->>DS: 진행 중인 Promise를 함께 기다림
    else 새 갱신
        RF->>RF: refreshNow(security)를 inFlight에 등록 (끝나면 삭제)
        Note over RF: 배당·분할은 DomesticDividendRefresher, 조회 기록 저장은 SecuritySearchWriter가 한다 (batch domestic-dividends 잡과 공용)
        RF->>SSR: findBy({ id: security.id })
        SSR->>DB: SELECT security_search WHERE id = ?
        SSR-->>RF: SecuritySearch[] (INCOME, SPLIT, PRICE)
        opt KRW이고 INCOME.lastSearchDate ≠ 오늘(todayInSeoul)
            RF->>RF: rangeOf(income, 2000-01-01, lastSearchDate − 1년) → { from, fromDate }
            RF->>DF: fetchAndSave(security, from, 오늘 + 1년)
            DF->>KC: getDividends(symbol, fromYmd, toYmd)
            KC->>KIS: GET /uapi/domestic-stock/v1/ksdinfo/dividend (tr_id HHKDB669102C0, 연속조회 최대 20페이지)
            KIS-->>KC: output1
            KC-->>DF: KisDividendItem[]
            opt 받은 항목 있음
                Note over DF,DPR: TradingDayReader.findCalendar(KR, from − 14일, to)가 거래일과 함께 market_holiday의 휴장일도 읽는다
                DF->>DPR: findTradingDays(KR, from − 14일, to)
                DPR->>DSR: find(select date, where id = KR7005930003, date BETWEEN)
                DSR->>DB: SELECT date FROM daily_security WHERE id = 삼성전자 AND date BETWEEN ? AND ?
                DPR-->>DF: KRX 거래일 목록
            end
            DF->>DF: fromKisItem: 현금(MONEY)·주식(STOCK) 행, 지급일 없는 행 제외, 배당락일 = krwExDividendDate(기준일, 거래일)
            opt 저장할 행 있음
                DF->>DR: upsert(rows, [id, paymentDate])
                DR->>DB: INSERT dividend ... ON DUPLICATE KEY UPDATE
            end
            alt 성공
                DF-->>RF: { fetched, saved }
                RF->>SSR: upsert({ id, type INCOME, lastSearchDate 오늘, fromDate }, [id, type])
                SSR->>DB: INSERT security_search ... ON DUPLICATE KEY UPDATE
            else 예외 (KIS 502 등)
                RF->>RF: logger.error만 남김 (조회 기록 없음, 다음 조회 때 재시도)
            end
        end
        opt KRW이고 SPLIT.lastSearchDate ≠ 오늘
            Note over RF,DB: INCOME과 같은 기간 규칙·성공 기록으로 StockSplitFetcher.fetchAndSave<br/>(KisClient.getFaceValueChanges, tr_id HHKDB669105C0 → StockSplitWriter.saveCollected, stock_split upsert)
        end
        RF->>RF: priceDate = KRW면 krwPriceDate() (15시30분 전이면 어제), USD면 usdPriceDate() (미 동부 16시30분 전이면 그쪽 어제)
        opt PRICE.lastSearchDate ≠ priceDate
            RF->>DPR: findOn(id, priceDate)
            DPR->>DSR: findOneBy({ id, date })
            DSR->>DB: SELECT daily_security WHERE id = ? AND date = ?
            DSR-->>RF: DailySecurity 또는 null
            opt 그날 시세 없음
                RF->>PF: fetchAndSave(security, priceDate)
                alt KRW
                    PF->>KC: getDailyPrices(symbol, ymd, ymd)
                    KC->>KIS: GET /uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice (FHKST03010100)
                    KIS-->>KC: output2
                    KC-->>PF: KisDailyPriceItem[]
                else USD
                    PF->>PF: toKisOverseasExchange(market) (NYSE·NASDAQ·AMEX가 아니면 0건으로 끝)
                    PF->>KC: getOverseasDailyPrices(exchange, symbol, ymd)
                    KC->>KIS: GET /uapi/overseas-price/v1/quotations/dailyprice (HHDFS76240000)
                    KIS-->>KC: output2
                    KC-->>PF: KisOverseasDailyPriceItem[]
                end
                PF->>PF: 그 날짜 행만 남겨 DailySecurity 행으로 변환
                opt 행 있음
                    PF->>DSR: upsert(rows, [id, date])
                    DSR->>DB: INSERT daily_security ... ON DUPLICATE KEY UPDATE
                end
                PF-->>RF: 저장 행 수 (0 또는 1)
            end
            alt 성공
                RF->>SSR: upsert({ id, type PRICE, lastSearchDate priceDate }, [id, type])
                SSR->>DB: INSERT security_search ... ON DUPLICATE KEY UPDATE
            else 예외
                RF->>RF: logger.error만 남김
            end
        end
        RF-->>DS: void (실패해도 예외를 던지지 않음)
    end
    DS->>DPR: findBetween(id, from 또는 null, to 또는 null)
    DPR->>DPR: dateRangeFilter(from, to)
    DPR->>DSR: find(where id·date 범위, order date ASC)
    DSR->>DB: SELECT daily_security WHERE id = ? (AND date BETWEEN / 이상 / 이하)
    DSR-->>DPR: DailySecurity[]
    DPR-->>DS: DailySecurity[]
    DS->>DS: 가격 4개 truncateByCurrency, to 생략 시 응답 to = todayInSeoul()
    DS-->>DC: DailyPriceResponse
    DC-->>C: 200 DailyPriceResponse
```

## 하위 흐름: KisClient.withToken

`KisClient`의 모든 조회(`getDividends`, `getDailyPrices`, `getOverseasDailyPrices`)가 거치는 토큰 처리. 위 다이어그램의 `KisClient → KIS Open API` 화살표마다 이 흐름이 들어 있다.

- 토큰은 `client_token`(`clientType = KIS`)에 저장해 재사용하고, 없을 때와 만료(HTTP 401 또는 `msg_cd` `EGW00121`·`EGW00123`)일 때만 새로 발급한다.
- 그 밖의 실패(HTTP 오류, `rt_cd ≠ 0`)는 502 `BadGatewayException`. `SecurityRefresher`는 이 예외를 잡아 로그만 남긴다.

```mermaid
sequenceDiagram
    participant KC as KisClient
    participant CTR as ClientTokenRepository
    participant KIS as KIS Open API
    participant DB as MySQL
    KC->>CTR: findOneBy({ clientType: KIS })
    CTR->>DB: SELECT client_token WHERE clientType = KIS
    CTR-->>KC: ClientToken 또는 null
    opt 저장된 토큰 없음
        KC->>KC: issueToken()
        KC->>KIS: POST /oauth2/tokenP (client_credentials, appkey, appsecret)
        alt 발급 실패
            KIS-->>KC: HTTP 오류
            KC-->>KC: 502 KIS 토큰 발급 실패
        end
        KIS-->>KC: access_token
        KC->>CTR: save(create({ clientType: KIS, token }))
        CTR->>DB: INSERT/UPDATE client_token
    end
    KC->>KIS: GET 조회 API (Bearer token, appkey, appsecret, tr_id)
    alt 401 또는 msg_cd EGW00121·EGW00123 (토큰 만료)
        KIS-->>KC: 만료 응답
        KC->>KC: issueToken() (위와 같이 발급·저장)
        KC->>KIS: 같은 조회 한 번 더
        alt 새 토큰도 만료 응답
            KC-->>KC: 502 새 토큰도 거부됨
        end
    else HTTP 오류 또는 rt_cd ≠ 0
        KC-->>KC: 502 KIS 조회 실패
    end
    KIS-->>KC: 응답 body
    KC-->>KC: output 목록 반환
```
