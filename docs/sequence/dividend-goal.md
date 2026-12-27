# DividendGoalController (`/dividend-goal`)

`apps/api/src/balance/restapi/dividend-goal.controller.ts` → `DividendGoalService`

## GET /dividend-goal

내 월 배당 목표(세후, 원)를 조회한다.

- 인증: JWT(Bearer)
- 응답: 200 `DividendGoalResponse` (`monthlyAmount: string | null`)

```mermaid
sequenceDiagram
    participant C as Client
    participant GC as DividendGoalController
    participant GS as DividendGoalService
    participant GR as DividendGoalRepository
    participant DB as MySQL
    C->>GC: GET /dividend-goal → getDividendGoal(user)
    GC->>GS: getDividendGoal(user)
    GS->>GR: findOneBy({ userId })
    GR->>DB: SELECT dividend_goal WHERE userId = ?
    GS-->>GC: { monthlyAmount } (행이 없으면 null)
    GC-->>C: 200 DividendGoalResponse
```

## PUT /dividend-goal

내 월 배당 목표를 저장한다. null이면 지운다.

- 인증: JWT(Bearer)
- 입력: body `updateDividendGoalSchema` (`monthlyAmount`: 1 ~ 999,999,999,999 정수 문자열 또는 null)
- 응답: 200 `DividendGoalResponse` (저장한 값)

```mermaid
sequenceDiagram
    participant C as Client
    participant GC as DividendGoalController
    participant GS as DividendGoalService
    participant GR as DividendGoalRepository
    participant DB as MySQL
    C->>GC: PUT /dividend-goal { monthlyAmount } → updateDividendGoal(user, body)
    GC->>GS: updateDividendGoal(user, body)
    alt monthlyAmount가 null
        GS->>GR: delete({ userId })
        GR->>DB: DELETE dividend_goal WHERE userId = ?
    else 금액 있음
        GS->>GR: upsertInChunks([{ userId, monthlyAmount }], ['userId'])
        GR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
    end
    GS-->>GC: { monthlyAmount }
    GC-->>C: 200 DividendGoalResponse
```
