# AccountController (`/accounts`)

`apps/api/src/user/restapi/account.controller.ts` → `AccountService` (`account.service.ts`) → `AccountReader`·`AccountWriter` (`apps/api/src/user/`)

- 모든 라우트에 `@UseGuards(AuthGuard('jwt'))`: Bearer access token이 필요하다(없으면 401).
- 속도 제한은 기본(IP당 분당 100회).
- 계좌 id는 사용자별로 매긴다(PK `userId + id`, 새 계좌 id = 내 계좌 중 max + 1).

## GET /accounts

내 계좌 목록을 id 순으로 돌려준다. `securityCompany`를 주면 그 증권사 계좌만.

- 인증/권한: Bearer access token
- 입력: query `accountListSchema` (`securityCompany?`)
- 응답: 200 `AccountListResponse` (`{ accounts: AccountDto[] }`)

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant VP as StandardSchemaValidationPipe
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant DB as MySQL
    C->>TG: GET /accounts?securityCompany
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>VP: @Query accountListSchema
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: getAccounts(user, query)
    AC->>AS: getAccounts(user, query)
    AS->>ARd: findByUser(userId, securityCompany?)
    ARd->>AR: find(where userId·securityCompany?, order id ASC)
    AR->>DB: SELECT account WHERE userId = ? (AND securityCompany = ?)
    AR-->>ARd: Account[]
    ARd-->>AS: Account[]
    AS->>AS: toAccountDto (id, securityCompany, accountType)
    AS-->>AC: AccountListResponse
    AC-->>C: 200 AccountListResponse
```

## POST /accounts

계좌를 만든다. `accountType`을 생략하면 일반(`NORMAL`) 계좌. 동시 생성 시 id가 겹치지 않도록 `User` 행을 잠근 뒤 채번한다.

- 인증/권한: Bearer access token
- 입력: body `createAccountSchema` (`securityCompany`, `accountType` 기본 `NORMAL`)
- 응답: 201 `AccountDto`
- 예외: 삭제된 사용자 401

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant VP as StandardSchemaValidationPipe
    participant AC as AccountController
    participant AS as AccountService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant AR as AccountRepository
    participant DB as MySQL
    C->>TG: POST /accounts { securityCompany, accountType? }
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>VP: @Body createAccountSchema (accountType 기본값 NORMAL)
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: createAccount(user, body)
    AC->>AS: createAccount(user, body)
    Note over AS,DB: @Transactional()
    AS->>AW: lockOwner(userId)
    AW->>UR: findOne(where id, lock pessimistic_write)
    UR->>DB: SELECT user WHERE id = ? FOR UPDATE
    UR-->>AW: User 또는 null
    alt 사용자 없음
        AW-->>C: 401 존재하지 않는 사용자입니다.
    end
    AS->>AW: create(userId, securityCompany, accountType)
    AW->>AR: findOne(where userId, order id DESC)
    AR->>DB: SELECT account WHERE userId = ? ORDER BY id DESC LIMIT 1
    AR-->>AW: 마지막 Account 또는 null
    AW->>AR: save(create({ userId, id: last.id + 1 또는 1, securityCompany, accountType }))
    AR->>DB: INSERT account
    AR-->>AW: Account
    AW-->>AS: Account
    AS-->>AC: AccountDto
    AC-->>C: 201 AccountDto
```

## DELETE /accounts/:id

내 계좌를 지운다. 매수 내역(매도분 포함)이 남아 있으면 지우지 않는다(외래키 CASCADE로 매수 내역까지 사라지는 것을 막기 위함).

- 인증/권한: Bearer access token
- 입력: param `accountIdParamSchema` (`id`, 양의 정수로 변환)
- 응답: 204 No Content
- 예외: 내 계좌 아님 404, 매수 내역 남음 400

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant VP as StandardSchemaValidationPipe
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AW as AccountWriter
    participant AR as AccountRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant DB as MySQL
    C->>TG: DELETE /accounts/:id
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>VP: @Param accountIdParamSchema (z.coerce.number)
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: deleteAccount(user, param)
    AC->>AS: deleteAccount(user, param)
    Note over AS,DB: @Transactional()
    AS->>ARd: getOwned(userId, id)
    ARd->>AR: findOneBy({ userId, id })
    AR->>DB: SELECT account WHERE userId = ? AND id = ?
    AR-->>ARd: Account 또는 null
    alt 내 계좌 아님
        ARd-->>C: 404 존재하지 않는 계좌입니다.
    end
    ARd-->>AS: Account
    AS->>ARd: hasPurchases(userId, account.id)
    ARd->>PDBR: existsBy({ userId, accountId })
    PDBR->>DB: SELECT 1 FROM purchase_date_balance WHERE userId = ? AND accountId = ? LIMIT 1
    PDBR-->>ARd: boolean
    ARd-->>AS: boolean
    alt 매수 내역 있음
        AS-->>C: 400 매수 내역이 남아 있는 계좌는 삭제할 수 없습니다.
    end
    AS->>AW: remove(account)
    AW->>AR: delete({ userId, id })
    AR->>DB: DELETE FROM account WHERE userId = ? AND id = ?
    AS-->>AC: void
    AC-->>C: 204 No Content
```

## PATCH /accounts/:id/type

내 계좌 하나의 타입(일반·ISA·IRP·연금저축)을 바꾼다.

- 인증/권한: Bearer access token
- 입력: param `accountIdParamSchema` (`id`), body `updateAccountTypeSchema` (`accountType`)
- 응답: 200 `AccountDto`
- 예외: 내 계좌 아님 404

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant VP as StandardSchemaValidationPipe
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AW as AccountWriter
    participant AR as AccountRepository
    participant DB as MySQL
    C->>TG: PATCH /accounts/:id/type { accountType }
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>VP: @Param accountIdParamSchema, @Body updateAccountTypeSchema
    alt 스키마 검증 실패
        VP-->>C: 400 Bad Request (필드별 메시지)
    end
    VP->>AC: updateAccountType(user, param, body)
    AC->>AS: updateAccountType(user, param, body)
    Note over AS: 트랜잭션 없음
    AS->>ARd: getOwned(userId, id)
    ARd->>AR: findOneBy({ userId, id })
    AR->>DB: SELECT account WHERE userId = ? AND id = ?
    AR-->>ARd: Account 또는 null
    alt 내 계좌 아님
        ARd-->>C: 404 존재하지 않는 계좌입니다.
    end
    ARd-->>AS: Account
    AS->>AW: updateType(account, accountType)
    AW->>AR: save(account) (accountType 변경)
    AR->>DB: UPDATE account SET accountType = ?
    AR-->>AW: Account
    AW-->>AS: Account
    AS-->>AC: AccountDto
    AC-->>C: 200 AccountDto
```
