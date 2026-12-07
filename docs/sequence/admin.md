# AdminController (`/admin`)

`apps/api/src/admin/restapi/admin.controller.ts` → `AdminService` (`admin.service.ts`)

- 컨트롤러 전체에 `@UseGuards(AuthGuard('jwt'), AdminGuard)`: Bearer access token이 있어야 하고(없으면 401), token의 `rules`에 `admin`이 있어야 한다(없으면 403).
- 속도 제한은 기본(IP당 분당 100회).
- `AdminService`는 Reader/Writer 없이 TypeORM Repository를 직접 쓴다.

## GET /admin/batch-histories

배치 실행 이력(`batch_history`)을 시작 시각 최신순으로 조회한다. `name`·`status`로 거를 수 있고 `limit`건까지 돌려준다.

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: query `batchHistorySchema` (`name?`, `status?`, `limit`)
- 응답: `BatchHistoryItemDto[]`

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant VP as StandardSchemaValidationPipe
    participant AC as AdminController
    participant AS as AdminService
    participant BHR as BatchHistoryRepository
    participant DB as MySQL
    C->>TG: GET /admin/batch-histories?name&status&limit
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>VP: @Query batchHistorySchema
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: getBatchHistories(query)
    AC->>AS: getBatchHistories(query)
    AS->>BHR: find(where name?·status?, order startedAt DESC·id DESC, take limit)
    BHR->>DB: SELECT batch_history WHERE ... ORDER BY startedAt DESC, id DESC LIMIT limit
    BHR-->>AS: BatchHistory[]
    AS-->>AC: BatchHistoryItemDto[]
    AC-->>C: 200 BatchHistoryItemDto[]
```

## GET /admin/security-searches/price

종목별 일별 시세 온라인 조회 기록(`security_search`, `type = PRICE`)을 `lastSearchDate` 최신순으로 돌려준다. 종목명은 `Security`에서 따로 읽는다.

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: 없음
- 응답: `PriceSearchItemDto[]` (종목이 없으면 `name: null`)

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant AC as AdminController
    participant AS as AdminService
    participant SSR as SecuritySearchRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>TG: GET /admin/security-searches/price
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>AC: getPriceSearches()
    AC->>AS: getPriceSearches()
    AS->>SSR: find(where type = PRICE, order lastSearchDate DESC·id ASC)
    SSR->>DB: SELECT security_search WHERE type = PRICE
    SSR-->>AS: SecuritySearch[]
    alt 조회 기록 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securityNamesOf(ids)
        AS->>SR: find(select id·name, where id IN (중복 제거한 ids))
        SR->>DB: SELECT id, name FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → name)
        AS->>AS: 행마다 { securityId, name 또는 null, lastSearchDate, createdAt, updatedAt }
        AS-->>AC: PriceSearchItemDto[]
    end
    AC-->>C: 200 PriceSearchItemDto[]
```

## GET /admin/client-tokens

외부 API 토큰(`client_token`)별 마지막 저장 시각을 최신순으로 돌려준다. 토큰 값은 읽지 않는다.

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: 없음
- 응답: `ClientTokenItemDto[]` (`clientType`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant AC as AdminController
    participant AS as AdminService
    participant CTR as ClientTokenRepository
    participant DB as MySQL
    C->>TG: GET /admin/client-tokens
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>AC: getClientTokens()
    AC->>AS: getClientTokens()
    AS->>CTR: find(select clientType·updatedAt, order updatedAt DESC·clientType ASC)
    CTR->>DB: SELECT clientType, updatedAt FROM client_token
    CTR-->>AS: ClientToken[]
    AS-->>AC: ClientTokenItemDto[]
    AC-->>C: 200 ClientTokenItemDto[]
```

## GET /admin/tax-free-dividends

관리자가 지정한 비과세 배당(감액배당) 기간 목록을 종목 id, 시작 기준일 순으로 돌려준다.

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: 없음
- 응답: `TaxFreeDividendItemDto[]` (`securityId`, `name`, `from`, `to`, `memo`, `createdAt`, `updatedAt`)

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant AC as AdminController
    participant AS as AdminService
    participant TFR as TaxFreeDividendRepository
    participant SR as SecurityRepository
    participant DB as MySQL
    C->>TG: GET /admin/tax-free-dividends
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>AC: getTaxFreeDividends()
    AC->>AS: getTaxFreeDividends()
    AS->>TFR: find(order id ASC·fromDate ASC)
    TFR->>DB: SELECT tax_free_dividend
    TFR-->>AS: TaxFreeDividend[]
    alt 지정 없음
        AS-->>AC: []
    else 있음
        AS->>AS: securityNamesOf(ids)
        AS->>SR: find(select id·name, where id IN (...))
        SR->>DB: SELECT id, name FROM security WHERE id IN (...)
        SR-->>AS: Security[] → Map(id → name)
        AS->>AS: toTaxFreeDividendItem(range, name 또는 null)
        AS-->>AC: TaxFreeDividendItemDto[]
    end
    AC-->>C: 200 TaxFreeDividendItemDto[]
```

## POST /admin/tax-free-dividends

KRW 종목의 비과세 배당 기간을 등록한다. 같은 종목·시작 기준일이 있으면 마지막 기준일·메모를 덮어쓴다(생략하면 null).

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: body `registerTaxFreeDividendSchema` (`securityId`, `from`, `to?`, `memo?`, `from ≤ to`)
- 응답: 201 `TaxFreeDividendItemDto`
- 예외: 종목 없음 404, KRW가 아닌 종목 400

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant VP as StandardSchemaValidationPipe
    participant AC as AdminController
    participant AS as AdminService
    participant SR as SecurityRepository
    participant TFR as TaxFreeDividendRepository
    participant DB as MySQL
    C->>TG: POST /admin/tax-free-dividends { securityId, from, to?, memo? }
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>VP: @Body registerTaxFreeDividendSchema (isOrderedDateRange 포함)
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: registerTaxFreeDividend(body)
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

- 인증/권한: Bearer access token + 관리자(`admin`)
- 입력: query `taxFreeDividendKeySchema` (`securityId`, `from`)
- 응답: 204 No Content
- 예외: 지정 없음 404

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AG as AdminGuard
    participant VP as StandardSchemaValidationPipe
    participant AC as AdminController
    participant AS as AdminService
    participant TFR as TaxFreeDividendRepository
    participant DB as MySQL
    C->>TG: DELETE /admin/tax-free-dividends?securityId&from
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AG: canActivate
    alt rules에 admin 없음
        AG-->>C: 403 관리자만 사용할 수 있습니다.
    end
    AG->>VP: @Query taxFreeDividendKeySchema
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: deleteTaxFreeDividend(query)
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
