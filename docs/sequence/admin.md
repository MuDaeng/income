# AdminController (`/admin`)

`apps/api/src/admin/restapi/admin.controller.ts` → `AdminService` (`admin.service.ts`)

- 컨트롤러 전체가 JWT + 관리자 인증이다(`@UseGuards(AuthGuard('jwt'), AdminGuard)`). 요청 제한은 기본(IP당 분당 100회).
- Guard 흐름(인증 실패 401·권한 없음 403·요청 제한 429)과 입력 검증(400)은 [README](./README.md#공통-요청-흐름)에 한 번만 적고, 다이어그램에는 그리지 않는다.
- `AdminService`는 Reader/Writer 없이 TypeORM Repository를 직접 쓴다.

## GET /admin/batch-histories

배치 실행 이력(`batch_history`)을 시작 시각 최신순으로 조회한다. `name`·`status`로 거를 수 있고 `limit`건까지 돌려준다.

- 인증: JWT + 관리자
- 입력: query `batchHistorySchema` (`name?`, `status?`, `limit`)
- 응답: `BatchHistoryItemDto[]`

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant BHR as BatchHistoryRepository
    participant DB as MySQL
    C->>AC: GET /admin/batch-histories?name&status&limit → getBatchHistories(query)
    AC->>AS: getBatchHistories(query)
    AS->>BHR: find(where name?·status?, order startedAt DESC·id DESC, take limit)
    BHR->>DB: SELECT batch_history WHERE ... ORDER BY startedAt DESC, id DESC LIMIT limit
    BHR-->>AS: BatchHistory[]
    AS-->>AC: BatchHistoryItemDto[]
    AC-->>C: 200 BatchHistoryItemDto[]
```

## GET /admin/request-logs

API 요청 기록(`request_log`)을 id 최신순으로 조회한다. 날짜·IP·사용자·상태코드 앞자리·경로 앞부분으로 거르고, `beforeId` 커서로 다음 페이지를 읽는다. 기록 자체는 `RequestLogMiddleware`가 남긴다([README](./README.md#공통-요청-흐름)).

- 인증: JWT + 관리자
- 입력: query `requestLogSchema` (`from?`, `to?`, `ip?`, `userId?`, `statusGroup?`, `path?`, `beforeId?`, `limit`)
- 응답: `RequestLogItemDto[]`

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant RLR as RequestLogRepository
    participant DB as MySQL
    C->>AC: GET /admin/request-logs?from&to&ip&userId&statusGroup&path&beforeId&limit → getRequestLogs(query)
    AC->>AS: getRequestLogs(query)
    Note over AS: from 00:00:00·to 23:59:59(KST) → requestedAt 조건,<br/>statusGroup → status BETWEEN n00 AND n99, path → url LIKE 'path%'(이스케이프)
    AS->>RLR: find(where requestedAt?·ip?·userId?·status?·url?·id < beforeId?, order id DESC, take limit)
    RLR->>DB: SELECT request_log WHERE ... ORDER BY id DESC LIMIT limit
    RLR-->>AS: RequestLog[]
    AS-->>AC: RequestLogItemDto[]
    AC-->>C: 200 RequestLogItemDto[]
```

## GET /admin/security-searches/price

종목별 일별 시세 온라인 조회 기록(`security_search`, `type = PRICE`)을 `lastSearchDate` 최신순으로 돌려준다. 종목명은 `Security`에서 따로 읽는다.

- 인증: JWT + 관리자
- 입력: 없음
- 응답: `PriceSearchItemDto[]` (종목이 없으면 `name: null`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SSR as SecuritySearchRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>AC: GET /admin/security-searches/price → getPriceSearches()
    AC->>AS: getPriceSearches()
    AS->>SSR: find(where type = PRICE, order lastSearchDate DESC·id ASC)
    SSR->>DB: SELECT security_search WHERE type = PRICE
    SSR-->>AS: SecuritySearch[]
    alt 조회 기록 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securitiesOf(ids)
        AS->>SR: find(select id·name·symbol, where id IN (중복 제거한 ids))
        SR->>DB: SELECT id, name, symbol FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → 이름·심볼)
        AS->>AS: 행마다 { securityId, name 또는 null, lastSearchDate, createdAt, updatedAt }
        AS-->>AC: PriceSearchItemDto[]
    end
    AC-->>C: 200 PriceSearchItemDto[]
```

## GET /admin/client-tokens

외부 API 토큰(`client_token`)별 마지막 저장 시각을 최신순으로 돌려준다. 토큰 값은 읽지 않는다.

- 인증: JWT + 관리자
- 입력: 없음
- 응답: `ClientTokenItemDto[]` (`clientType`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant CTR as ClientTokenRepository
    participant DB as MySQL
    C->>AC: GET /admin/client-tokens → getClientTokens()
    AC->>AS: getClientTokens()
    AS->>CTR: find(select clientType·updatedAt, order updatedAt DESC·clientType ASC)
    CTR->>DB: SELECT clientType, updatedAt FROM client_token
    CTR-->>AS: ClientToken[]
    AS-->>AC: ClientTokenItemDto[]
    AC-->>C: 200 ClientTokenItemDto[]
```

## GET /admin/tax-free-dividends

관리자가 지정한 비과세 배당(감액배당) 기간 목록을 종목 id, 시작 기준일 순으로 돌려준다.

- 인증: JWT + 관리자
- 입력: 없음
- 응답: `TaxFreeDividendItemDto[]` (`securityId`, `name`, `from`, `to`, `memo`, `createdAt`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant TFR as TaxFreeDividendRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>AC: GET /admin/tax-free-dividends → getTaxFreeDividends()
    AC->>AS: getTaxFreeDividends()
    AS->>TFR: find(order id ASC·fromDate ASC)
    TFR->>DB: SELECT tax_free_dividend
    TFR-->>AS: TaxFreeDividend[]
    alt 지정 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securitiesOf(ids)
        AS->>SR: find(select id·name·symbol, where id IN (...))
        SR->>DB: SELECT id, name, symbol FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → 이름·심볼)
        AS->>AS: toTaxFreeDividendItem(range, name 또는 null)
        AS-->>AC: TaxFreeDividendItemDto[]
    end
    AC-->>C: 200 TaxFreeDividendItemDto[]
```

## POST /admin/tax-free-dividends

KRW 종목의 비과세 배당 기간을 등록한다. 같은 종목·시작 기준일이 있으면 마지막 기준일·메모를 덮어쓴다(생략하면 null).

- 인증: JWT + 관리자
- 입력: body `registerTaxFreeDividendSchema` (`securityId`, `from`, `to?`, `memo?`, `from ≤ to`)
- 응답: 201 `TaxFreeDividendItemDto`
- 예외: 종목 없음 404, KRW가 아닌 종목 400

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SR as SecurityRepository
    participant TFR as TaxFreeDividendRepository
    participant DB as MySQL
    C->>AC: POST /admin/tax-free-dividends { securityId, from, to?, memo? } → registerTaxFreeDividend(body)
    AC->>AS: registerTaxFreeDividend(body)
    AS->>SR: findOne(select id·name·currency, where id = securityId)
    SR->>DB: SELECT id, name, currency FROM security WHERE id = ?
    SR-->>AS: Security 또는 null
    alt 종목 없음
        AS-->>C: 404 종목을 찾을 수 없습니다
    else currency가 KRW 아님
        AS-->>C: 400 원화(KRW) 종목만 지정할 수 있습니다
    end
    AS->>TFR: upsert({ id, fromDate: from, toDate: to 또는 null, memo 또는 null }, [id, fromDate])
    TFR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
    AS->>TFR: findOneOrFail(where id·fromDate)
    TFR->>DB: SELECT tax_free_dividend WHERE id = ? AND fromDate = ?
    TFR-->>AS: TaxFreeDividend
    AS->>AS: toTaxFreeDividendItem(saved, security.name)
    AS-->>AC: TaxFreeDividendItemDto
    AC-->>C: 201 TaxFreeDividendItemDto
```

## DELETE /admin/tax-free-dividends

종목 + 시작 기준일로 비과세 배당 기간 하나를 지운다.

- 인증: JWT + 관리자
- 입력: query `taxFreeDividendKeySchema` (`securityId`, `from`)
- 응답: 204 No Content
- 예외: 지정 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant TFR as TaxFreeDividendRepository
    participant DB as MySQL
    C->>AC: DELETE /admin/tax-free-dividends?securityId&from → deleteTaxFreeDividend(query)
    AC->>AS: deleteTaxFreeDividend(query)
    AS->>TFR: delete({ id: securityId, fromDate: from })
    TFR->>DB: DELETE FROM tax_free_dividend WHERE id = ? AND fromDate = ?
    TFR-->>AS: { affected }
    alt affected = 0
        AS-->>C: 404 비과세 배당 지정을 찾을 수 없습니다.
    end
    AS-->>AC: void
    AC-->>C: 204 No Content
```

## GET /admin/high-dividend-companies

관리자가 지정한 고배당기업 목록을 배당 지급연도 최신순, 종목 id 순으로 돌려준다.

- 인증: JWT + 관리자
- 입력: 없음
- 응답: `HighDividendCompanyItemDto[]` (`securityId`, `name`, `symbol`, `year`, `memo`, `createdAt`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant HDR as HighDividendCompanyRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>AC: GET /admin/high-dividend-companies → getHighDividendCompanies()
    AC->>AS: getHighDividendCompanies()
    AS->>HDR: find(order year DESC·securityId ASC)
    HDR->>DB: SELECT high_dividend_company
    HDR-->>AS: HighDividendCompany[]
    alt 지정 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securitiesOf(ids)
        AS->>SR: find(select id·name·symbol, where id IN (...))
        SR->>DB: SELECT id, name, symbol FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → 이름·심볼)
        AS->>AS: toHighDividendCompanyItem(company, 종목 또는 undefined)
        AS-->>AC: HighDividendCompanyItemDto[]
    end
    AC-->>C: 200 HighDividendCompanyItemDto[]
```

## POST /admin/high-dividend-companies

KRW 개별주식을 그 배당 지급연도의 고배당기업으로 등록한다. 같은 종목·연도가 있으면 메모를 덮어쓴다(생략하면 null).

- 인증: JWT + 관리자
- 입력: body `registerHighDividendCompanySchema` (`securityId`, `year` 2026~2029, `memo?`)
- 응답: 201 `HighDividendCompanyItemDto`
- 예외: 종목 없음 404, KRW 개별주식이 아닌 종목(ETF·리츠 포함) 400

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SR as SecurityRepository
    participant HDR as HighDividendCompanyRepository
    participant DB as MySQL
    C->>AC: POST /admin/high-dividend-companies { securityId, year, memo? } → registerHighDividendCompany(body)
    AC->>AS: registerHighDividendCompany(body)
    AS->>SR: findOne(select id·name·symbol·currency·type, where id = securityId)
    SR->>DB: SELECT id, name, symbol, currency, type FROM security WHERE id = ?
    SR-->>AS: Security 또는 null
    alt 종목 없음
        AS-->>C: 404 종목을 찾을 수 없습니다
    else KRW 개별주식 아님 (isDomesticStock)
        AS-->>C: 400 원화(KRW) 개별주식만 지정할 수 있습니다
    end
    AS->>HDR: upsert({ securityId, year, memo 또는 null }, [securityId, year])
    HDR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
    AS->>HDR: findOneOrFail(where securityId·year)
    HDR->>DB: SELECT high_dividend_company WHERE securityId = ? AND year = ?
    HDR-->>AS: HighDividendCompany
    AS->>AS: toHighDividendCompanyItem(saved, security)
    AS-->>AC: HighDividendCompanyItemDto
    AC-->>C: 201 HighDividendCompanyItemDto
```

## DELETE /admin/high-dividend-companies

종목 + 배당 지급연도로 고배당기업 지정 하나를 지운다.

- 인증: JWT + 관리자
- 입력: query `highDividendCompanyKeySchema` (`securityId`, `year`)
- 응답: 204 No Content
- 예외: 지정 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant HDR as HighDividendCompanyRepository
    participant DB as MySQL
    C->>AC: DELETE /admin/high-dividend-companies?securityId&year → deleteHighDividendCompany(query)
    AC->>AS: deleteHighDividendCompany(query)
    AS->>HDR: delete({ securityId, year })
    HDR->>DB: DELETE FROM high_dividend_company WHERE securityId = ? AND year = ?
    HDR-->>AS: { affected }
    alt affected = 0
        AS-->>C: 404 고배당기업 지정을 찾을 수 없습니다.
    end
    AS-->>AC: void
    AC-->>C: 204 No Content
```

## GET /admin/stock-splits

주식 분할·병합 목록을 적용일 최신순으로 돌려준다. 자동 수집분(KIS·MASSIVE)도 포함한다.

- 인증: JWT + 관리자
- 입력: 없음
- 응답: `StockSplitItemDto[]` (`securityId`, `name`, `effectiveDate`, `ratioFrom`, `ratioTo`, `source`, `createdAt`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SPR as StockSplitRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>AC: GET /admin/stock-splits → getStockSplits()
    AC->>AS: getStockSplits()
    AS->>SPR: find(order effectiveDate DESC·id ASC)
    SPR->>DB: SELECT stock_split
    SPR-->>AS: StockSplit[]
    alt 분할 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securitiesOf(ids)
        AS->>SR: find(select id·name·symbol, where id IN (...))
        SR->>DB: SELECT id, name, symbol FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → 이름·심볼)
        AS-->>AC: StockSplitItemDto[]
    end
    AC-->>C: 200 StockSplitItemDto[]
```

## POST /admin/stock-splits

분할·병합을 직접 등록한다(출처 MANUAL). 같은 종목·적용일이 있으면 자동 수집분도 덮어쓴다.

- 인증: JWT + 관리자
- 입력: body `registerStockSplitSchema` (`securityId`, `effectiveDate`, `ratioFrom`, `ratioTo`)
- 응답: 201 `StockSplitItemDto`
- 예외: 종목 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SR as SecurityRepository
    participant SPR as StockSplitRepository
    participant DB as MySQL
    C->>AC: POST /admin/stock-splits { securityId, effectiveDate, ratioFrom, ratioTo } → registerStockSplit(body)
    AC->>AS: registerStockSplit(body)
    AS->>SR: findOne(select id·name·symbol, where id = securityId)
    SR->>DB: SELECT id, name, symbol FROM security WHERE id = ?
    SR-->>AS: Security 또는 null
    alt 종목 없음
        AS-->>C: 404 종목을 찾을 수 없습니다
    end
    AS->>SPR: upsert({ id, effectiveDate, ratioFrom, ratioTo, source MANUAL }, [id, effectiveDate])
    SPR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
    AS->>SPR: findOneOrFail(where id·effectiveDate)
    SPR->>DB: SELECT stock_split WHERE id = ? AND effectiveDate = ?
    SPR-->>AS: StockSplit
    AS-->>AC: StockSplitItemDto
    AC-->>C: 201 StockSplitItemDto
```

## DELETE /admin/stock-splits

종목 + 적용일로 직접 등록한 분할 하나를 지운다.

- 인증: JWT + 관리자
- 입력: query `stockSplitKeySchema` (`securityId`, `effectiveDate`)
- 응답: 204 No Content
- 예외: 없음 404, 자동 수집분 400

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AdminController
    participant AS as AdminService
    participant SPR as StockSplitRepository
    participant DB as MySQL
    C->>AC: DELETE /admin/stock-splits?securityId&effectiveDate → deleteStockSplit(query)
    AC->>AS: deleteStockSplit(query)
    AS->>SPR: findOne(where id·effectiveDate)
    SPR->>DB: SELECT stock_split WHERE id = ? AND effectiveDate = ?
    SPR-->>AS: StockSplit 또는 null
    alt 없음
        AS-->>C: 404 주식 분할을 찾을 수 없습니다.
    else source가 MANUAL 아님
        AS-->>C: 400 자동 수집한 분할은 삭제할 수 없습니다
    end
    AS->>SPR: delete({ id, effectiveDate })
    SPR->>DB: DELETE FROM stock_split WHERE id = ? AND effectiveDate = ?
    AS-->>AC: void
    AC-->>C: 204 No Content
```
