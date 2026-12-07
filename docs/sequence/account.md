# AccountController (`/accounts`)

`apps/api/src/user/restapi/account.controller.ts` → `AccountService` (`account.service.ts`) → `AccountReader`·`AccountWriter` (`apps/api/src/user/`)

- 모든 라우트가 JWT(Bearer) 인증이다(`@UseGuards(AuthGuard('jwt'))`). 요청 제한은 기본(IP당 분당 100회).
- Guard 흐름(인증 실패 401·권한 없음 403·요청 제한 429)과 입력 검증(400)은 [README](./README.md#공통-요청-흐름)에 한 번만 적고, 다이어그램에는 그리지 않는다.
- 계좌 id는 사용자별로 매긴다(PK `userId + id`, 새 계좌 id = 내 계좌 중 max + 1).

## GET /accounts

내 계좌 목록을 id 순으로 돌려준다. `securityCompany`를 주면 그 증권사 계좌만.

- 인증: JWT(Bearer)
- 입력: query `accountListSchema` (`securityCompany?`)
- 응답: 200 `AccountListResponse` (`{ accounts: AccountDto[] }`)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AR as AccountRepository
    participant DB as MySQL
    C->>AC: GET /accounts?securityCompany → getAccounts(user, query)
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

- 인증: JWT(Bearer)
- 입력: body `createAccountSchema` (`securityCompany`, `accountType` 기본 `NORMAL`)
- 응답: 201 `AccountDto`
- 예외: 삭제된 사용자 401

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AccountController
    participant AS as AccountService
    participant AW as AccountWriter
    participant UR as UserRepository
    participant AR as AccountRepository
    participant DB as MySQL
    C->>AC: POST /accounts { securityCompany, accountType? } → createAccount(user, body)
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

- 인증: JWT(Bearer)
- 입력: param `accountIdParamSchema` (`id`, 양의 정수로 변환)
- 응답: 204 No Content
- 예외: 내 계좌 아님 404, 매수 내역 남음 400

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AW as AccountWriter
    participant AR as AccountRepository
    participant PDBR as PurchaseDateBalanceRepository
    participant DB as MySQL
    C->>AC: DELETE /accounts/:id → deleteAccount(user, param)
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

- 인증: JWT(Bearer)
- 입력: param `accountIdParamSchema` (`id`), body `updateAccountTypeSchema` (`accountType`)
- 응답: 200 `AccountDto`
- 예외: 내 계좌 아님 404

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AccountController
    participant AS as AccountService
    participant ARd as AccountReader
    participant AW as AccountWriter
    participant AR as AccountRepository
    participant DB as MySQL
    C->>AC: PATCH /accounts/:id/type { accountType } → updateAccountType(user, param, body)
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
