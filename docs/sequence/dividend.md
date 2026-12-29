# DividendController (`/dividends`)

`apps/api/src/security/restapi/dividend.controller.ts` → `DividendService` (`dividend.service.ts`)

- 로그인 없이 호출할 수 있다.
- 종목마다 외부 API(KIS) 갱신을 일으키므로 `@Throttle(PRICE_THROTTLE)`: IP당 분당 30회.
- Guard 흐름(인증 실패 401·권한 없음 403·요청 제한 429)과 입력 검증(400)은 [README](./README.md#공통-요청-흐름)에 한 번만 적고, 다이어그램에는 그리지 않는다.
- `SecurityRefresher`와 `KisClient`의 흐름은 [daily-security.md](./daily-security.md)와 같다. 이 파일에도 갱신 흐름을 그대로 그린다.

## GET /dividends

ISIN(`securityId`, 완전일치)으로 종목의 현금배당(`MONEY`) 1주당 금액을 지급월(`paymentDate`의 년월)별로 합산해 월 오름차순으로 돌려준다. 읽기 전에 그 종목을 KIS에서 갱신한다.

- 인증: 없음
- 요청 제한: `PRICE_THROTTLE` (IP당 분당 30회)
- 입력: query `monthlyDividendSchema` (`securityId`)
- 응답: 200 `MonthlyDividendResponse` (`security`, `months[]: { month, amount, count }`)
- 예외: 종목 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant DC as DividendController
    participant DVS as DividendService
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
    C->>DC: GET /dividends?securityId → getMonthlyDividends(query)
    DC->>DVS: getMonthlyDividends(query)
    DVS->>SR: findOneBy({ id: securityId })
    SR->>DB: SELECT security WHERE id = ?
    SR-->>DVS: Security 또는 null
    alt 종목 없음
        DVS-->>C: 404 종목을 찾을 수 없습니다.
    end
    DVS->>RF: refresh(security)
    alt currency가 KRW·USD가 아님
        RF-->>DVS: 바로 반환 (갱신 안 함)
    else 같은 종목 갱신이 진행 중 (inFlight Map)
        RF-->>DVS: 진행 중인 Promise를 함께 기다림
    else 새 갱신
        RF->>RF: refreshNow(security)를 inFlight에 등록 (끝나면 삭제)
        Note over RF: 배당·분할은 DomesticDividendRefresher, 조회 기록 저장은 SecuritySearchWriter가 한다 (batch domestic-dividends 잡과 공용)
        RF->>SSR: findBy({ id: security.id })
        SSR->>DB: SELECT security_search WHERE id = ?
        SSR-->>RF: SecuritySearch[] (INCOME, PRICE)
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
        RF-->>DVS: void (실패해도 예외를 던지지 않음)
    end
    DVS->>DR: find(where id·type MONEY, order paymentDate ASC)
    DR->>DB: SELECT dividend WHERE id = ? AND type = MONEY ORDER BY paymentDate
    DR-->>DVS: Dividend[]
    loop 배당 행마다
        DVS->>DVS: month = paymentDate 앞 7자리, 행마다 truncateByCurrency 후 월 합계·건수에 더함
    end
    DVS->>DVS: 월 합계를 다시 truncateByCurrency
    DVS-->>DC: MonthlyDividendResponse
    DC-->>C: 200 MonthlyDividendResponse
```
