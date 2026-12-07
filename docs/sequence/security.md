# SecurityController (`/securities`)

`apps/api/src/security/restapi/security.controller.ts` → `SecurityService` (`security.service.ts`)

- 로그인 없이 호출할 수 있다.
- 속도 제한은 기본(IP당 분당 100회). 외부 API를 부르지 않는다(종목 목록은 batch가 Toss에서 받는다).

## GET /securities

종목 검색. symbol 완전일치 → 종목명 완전일치 → 종목명 부분일치(종목명 순) 순서로 중복 없이 합쳐 최대 20건(`SEARCH_LIMIT`)을 돌려주고, 종목마다 저장된 최근 종가를 붙인다. ISIN으로는 찾지 않는다.

- 인증/권한: 없음
- 입력: query `searchSecuritiesSchema` (`keyword`, trim 후 1자 이상)
- 응답: 200 `SecuritySearchItemDto[]` (`id`, `symbol`, `name`, `currency`, `closingPrice`·`priceDate`: 시세 없으면 null)

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant VP as StandardSchemaValidationPipe
    participant SC as SecurityController
    participant SS as SecurityService
    participant SR as SecurityRepository
    participant DPR as DailyPriceReader
    participant DSR as DailySecurityRepository
    participant DB as MySQL
    C->>TG: GET /securities?keyword
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>VP: @Query searchSecuritiesSchema
    alt keyword 비어 있음
        VP-->>C: 400 symbol 또는 종목명을 입력하세요.
    end
    VP->>SC: search(query)
    SC->>SS: searchSecurities(query)
    SS->>SR: find(where symbol = keyword, order id, take 20)
    SR->>DB: SELECT security WHERE symbol = ? LIMIT 20
    SR-->>SS: bySymbol
    SS->>SR: find(where name = keyword, order id, take 20)
    SR->>DB: SELECT security WHERE name = ? LIMIT 20
    SR-->>SS: byExactName
    SS->>SS: escapeLike(keyword) (백슬래시·%·_ escape)
    SS->>SR: find(where name LIKE %keyword%, order name·id, take 20)
    SR->>DB: SELECT security WHERE name LIKE ? ORDER BY name, id LIMIT 20
    SR-->>SS: byName
    SS->>SS: 세 목록을 순서대로 합치고 id 중복 제거, 앞 20건
    loop 종목마다 (순서대로)
        SS->>DPR: findLatest(id)
        DPR->>DSR: findOne(where id, order date DESC)
        DSR->>DB: SELECT daily_security WHERE id = ? ORDER BY date DESC LIMIT 1
        DSR-->>DPR: DailySecurity 또는 null
        DPR-->>SS: 최근 시세
        SS->>SS: closingPrice = truncateByCurrency 또는 null, priceDate 또는 null
    end
    SS-->>SC: SecuritySearchItemDto[]
    SC-->>C: 200 SecuritySearchItemDto[]
```
