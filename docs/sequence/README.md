# API 시퀀스 다이어그램

`apps/api`(NestJS HTTP API)의 엔드포인트마다 요청이 어떤 클래스와 메서드를 거쳐 DB·외부 API까지 가는지 Mermaid `sequenceDiagram`으로 정리한 문서다. batch 앱(`apps/batch`)은 다루지 않는다.

- 기준 코드: `3683834` (2026-12-07)
- 전역 prefix는 없다(`main.ts`에 `setGlobalPrefix` 없음). 경로는 컨트롤러 경로 그대로다.
- 코드가 바뀌면 이 문서도 함께 고친다. 다이어그램은 실제 코드를 읽고 그렸고, 코드에 없는 호출은 넣지 않았다.

## 목차

| 파일 | 컨트롤러 | 엔드포인트 수 |
|---|---|---|
| [admin.md](./admin.md) | `AdminController` (`/admin`) | 10 |
| [auth.md](./auth.md) | `AuthController` (`/auth`) | 5 |
| [account.md](./account.md) | `AccountController` (`/accounts`) | 4 |
| [balance.md](./balance.md) | `BalanceController` (`/balance`) | 18 |
| [dividend-goal.md](./dividend-goal.md) | `DividendGoalController` (`/dividend-goal`) | 2 |
| [daily-security.md](./daily-security.md) | `DailySecurityController` (`/daily-securities`) | 1 |
| [dividend.md](./dividend.md) | `DividendController` (`/dividends`) | 1 |
| [security.md](./security.md) | `SecurityController` (`/securities`) | 1 |
| [notification.md](./notification.md) | `NotificationController` (`/notifications`) | 5 |
| 합계 | | 47 |

### admin.md
- [GET /admin/batch-histories](./admin.md#get-adminbatch-histories)
- [GET /admin/request-logs](./admin.md#get-adminrequest-logs)
- [GET /admin/security-searches/price](./admin.md#get-adminsecurity-searchesprice)
- [GET /admin/client-tokens](./admin.md#get-adminclient-tokens)
- [GET /admin/tax-free-dividends](./admin.md#get-admintax-free-dividends)
- [POST /admin/tax-free-dividends](./admin.md#post-admintax-free-dividends)
- [DELETE /admin/tax-free-dividends](./admin.md#delete-admintax-free-dividends)
- [GET /admin/high-dividend-companies](./admin.md#get-adminhigh-dividend-companies)
- [POST /admin/high-dividend-companies](./admin.md#post-adminhigh-dividend-companies)
- [DELETE /admin/high-dividend-companies](./admin.md#delete-adminhigh-dividend-companies)
- [GET /admin/stock-splits](./admin.md#get-adminstock-splits)
- [POST /admin/stock-splits](./admin.md#post-adminstock-splits)
- [DELETE /admin/stock-splits](./admin.md#delete-adminstock-splits)

### notification.md
- [GET /notifications/settings](./notification.md#get-notificationssettings)
- [PUT /notifications/consents](./notification.md#put-notificationsconsents)
- [PUT /notifications/subscriptions](./notification.md#put-notificationssubscriptions)
- [POST /notifications/subscriptions/delete](./notification.md#post-notificationssubscriptionsdelete)
- [POST /notifications/test](./notification.md#post-notificationstest)

### auth.md
- [GET /auth/google](./auth.md#get-authgoogle)
- [GET /auth/google/callback](./auth.md#get-authgooglecallback)
- [POST /auth/access](./auth.md#post-authaccess)
- [POST /auth/reissue](./auth.md#post-authreissue)
- [GET /auth/me](./auth.md#get-authme)

### account.md
- [GET /accounts](./account.md#get-accounts)
- [POST /accounts](./account.md#post-accounts)
- [DELETE /accounts/:id](./account.md#delete-accountsid)
- [PATCH /accounts/:id/type](./account.md#patch-accountsidtype)

### balance.md
- [POST /balance](./balance.md#post-balance)
- [POST /balance/sale](./balance.md#post-balancesale)
- [POST /balance/sale/bulk](./balance.md#post-balancesalebulk)
- [POST /balance/toss](./balance.md#post-balancetoss)
- [POST /balance/kis](./balance.md#post-balancekis)
- [POST /balance/kiwoom](./balance.md#post-balancekiwoom)
- [GET /balance](./balance.md#get-balance)
- [GET /balance/purchases](./balance.md#get-balancepurchases)
- [PATCH /balance/purchases](./balance.md#patch-balancepurchases)
- [PATCH /balance/purchases/sale](./balance.md#patch-balancepurchasessale)
- [PATCH /balance/purchases/account](./balance.md#patch-balancepurchasesaccount)
- [DELETE /balance/purchases](./balance.md#delete-balancepurchases)
- [GET /balance/dividends](./balance.md#get-balancedividends)
- [GET /balance/dividend-metrics](./balance.md#get-balancedividend-metrics)
- [GET /balance/dividend-forecast](./balance.md#get-balancedividend-forecast)
- [GET /balance/returns](./balance.md#get-balancereturns)
- [GET /balance/monthly](./balance.md#get-balancemonthly)
- [GET /balance/capital-gains](./balance.md#get-balancecapital-gains)

### dividend-goal.md
- [GET /dividend-goal](./dividend-goal.md#get-dividend-goal)
- [PUT /dividend-goal](./dividend-goal.md#put-dividend-goal)

### daily-security.md
- [GET /daily-securities](./daily-security.md#get-daily-securities)

### dividend.md
- [GET /dividends](./dividend.md#get-dividends)

### security.md
- [GET /securities](./security.md#get-securities)

## 공통 요청 흐름

모든 요청은 아래 순서로 처리된다. **다이어그램은 레이어만 그린다**: `Client` → Controller → Service → 구현 계층(Reader/Writer/Fetcher/Refresher/Calculator, `TokenProvider` 등) → Repository(MySQL) / 외부 Client(`KisClient` 등)와 외부 시스템(KIS, Google). 1~5단계의 미들웨어·Guard·Strategy·Pipe는 여기에만 글로 적고 다이어그램에는 참여자로도, 분기로도 그리지 않는다. 각 엔드포인트 제목 아래에 `인증:` 한 줄(`JWT(Bearer)`, `JWT + 관리자`, `refresh token 쿠키`, `없음`)과, 기본이 아닌 경우 `요청 제한:` 한 줄로 어느 Guard를 거치는지 적는다.

1. **Express 미들웨어** (`main.ts`, `ApiModule`, `AuthModule`)
   - JSON body parser(한도 1mb), `cookie-parser`, CORS(`FRONTEND_URL1`·`FRONTEND_URL2`, credentials 허용)
   - `RefreshTokenContextMiddleware`: 모든 라우트(`*path`)에서 `AsyncLocalStorage` 컨텍스트를 열고 `res`를 넣는다. 서비스가 부르는 `RefreshTokenContext`가 이 컨텍스트로 refresh token cookie를 읽고 쓴다(이 서비스 호출은 다이어그램에 그린다).
   - `RequestIpMiddleware`: 모든 라우트에서 클라이언트 IP(`req.ip`)를 `AsyncLocalStorage` 컨텍스트에 둔다. 저장할 때 `RequestIpSubscriber`가 `BaseTimeEntity`의 `createdIp`·`updatedIp`에 넣는다.
   - `RequestLogMiddleware`: 모든 라우트에서(`OPTIONS` 제외) 응답이 끝나면(`res` `'finish'`) `RequestLogWriter.insert`로 `request_log`에 한 행(시각, IP, 사용자 id, 메서드, url, 상태코드, 소요 시간, User-Agent)을 남긴다. 404·401·403·500도 남고, 저장 실패는 경고 로그만 남긴다. 다이어그램에는 그리지 않는다([docs/api/request-log.md](../api/request-log.md)).
2. **전역 Guard: `ThrottlerGuard`** (`APP_GUARD`, `rate-limit.ts`)
   - 클라이언트 IP(`req.ip`, `trust proxy 1`)마다 1분 창. 기본 100회, `@Throttle(AUTH_THROTTLE)` 라우트(`/auth/google`, `/auth/google/callback`, `/auth/access`, `/auth/reissue`) 10회, `@Throttle(PRICE_THROTTLE)` 라우트(`GET /daily-securities`, `GET /dividends`) 30회, `@Throttle(NOTIFICATION_TEST_THROTTLE)` 라우트(`POST /notifications/test`) 5회. 넘으면 **429**.
3. **컨트롤러·라우트 Guard** (컨트롤러에 붙은 것 → 라우트에 붙은 것 순서)
   - `인증: JWT(Bearer)` = `AuthGuard('jwt')` + `JwtStrategy`: `Authorization: Bearer <accessToken>`을 access secret으로 검증(만료 포함). 없거나 유효하지 않으면 **401**. 통과하면 `JwtStrategy.validate(payload)`가 `AuthUser { id, rules }`를 `req.user`에 넣고, 컨트롤러는 `@CurrentUser()`로 받는다.
   - `인증: JWT + 관리자` = 위 + `AdminGuard`: `req.user.rules`에 `admin`이 없으면 **403** (`/admin/*` 전체).
   - `인증: refresh token 쿠키` = `RefreshTokenGuard`: cookie `refreshToken`을 `TokenProvider.verifyRefreshToken`으로 검증. 없거나 유효하지 않으면 **401**. 통과하면 token과 `sub`를 `RefreshTokenContext`에 넣는다 (`/auth/access`, `/auth/reissue`).
   - `AuthGuard('google')` + `GoogleStrategy` + `OAuthStateStore`: Google OAuth (`/auth/google`, `/auth/google/callback`). state cookie 발급·검증(불일치 **401**), code 교환, 프로필 조회, `GoogleStrategy.validate`(이메일 없으면 **401**)를 한다. 로직 대부분이 여기 있으므로 [auth.md](./auth.md)에서 다이어그램 위 설명과 Note로 요약하고, `validate`가 부르는 `AuthService.findOrCreateOauthUser`부터 그린다.
4. **Pipe: `StandardSchemaValidationPipe`** (전역, `main.ts`)
   - `@Body({ schema })`·`@Query({ schema })`·`@Param({ schema })`의 Zod 스키마로 검증. 실패하면 **400**(필드별 메시지). 기본값(`default`)과 형 변환(`z.coerce`)도 여기서 적용된다. 각 엔드포인트의 `입력:` 줄에 스키마 이름과 규칙을 적는다.
5. **Interceptor**: 없음.
6. **Controller → Service**: 컨트롤러 메서드는 입력을 서비스 메서드에 넘기고 결과를 그대로 돌려준다. 다이어그램은 `Client`가 Controller를 부르는 화살표(`요청 → 핸들러(...)`)에서 시작한다.
7. **예외 처리**: 서비스·구현 계층이 던진 `HttpException`(`NotFoundException` 404, `BadRequestException` 400, `UnauthorizedException` 401, `BadGatewayException` 502 등)은 Nest 기본 예외 필터가 JSON 응답으로 바꾼다. 별도 예외 필터는 없다. 이 업무 분기는 다이어그램에 `alt`로 그린다.

## 표기 규칙

- **참여자 이름은 실제 클래스명**이다. 예: `BalanceController`, `BalanceService`, `PurchaseWriter`. Guard·Strategy·Pipe·미들웨어는 참여자로 두지 않는다(위 공통 요청 흐름 참고).
- **`XxxRepository`** 는 TypeORM `Repository<Xxx>` (서비스 생성자의 `@InjectRepository(Xxx)`)다. 예: `PurchaseDateBalanceRepository` = `Repository<PurchaseDateBalance>`. 참여자 `MySQL`은 그 Repository가 실행하는 쿼리다. 화살표에는 TypeORM 메서드와 조건을 적고, DB 쪽 화살표에는 쿼리 요지를 적는다.
- 첫 화살표 `Client → Controller`에는 HTTP 요청과 호출되는 핸들러를 `GET /path?query → handler(user, query)`처럼 함께 적는다.
- 실선 화살표(`->>`)는 호출, 점선 화살표(`-->>`)는 반환이다. 예외는 그 예외를 던지는 참여자에서 `Client`로 바로 점선을 그린다(실제 응답 변환은 Nest 기본 예외 필터가 한다). 반환 화살표에는 응답 DTO 이름이나 값 모양을 적는다.
- `alt`는 분기(서비스·구현 계층의 예외 포함), `opt`는 조건이 맞을 때만 하는 일, `loop`는 반복, `Note`는 계산 단계·설명이다. Guard 쪽 실패(401·403·429)와 Pipe의 400은 그리지 않는다.
- 상태 코드: 성공은 Nest 기본값(`GET`·`PATCH` 200, `POST` 201)이고, `@HttpCode`가 붙은 라우트(`DELETE` 204, `/auth/access`·`/auth/reissue` 200)는 그 값이다.
- `@Transactional()`(`typeorm-transactional`) 메서드는 Note로 트랜잭션 범위를 표시한다. 그 안의 Repository 호출은 같은 트랜잭션이다.
- 같은 사용자의 쓰기는 `AccountWriter.lockOwner(userId)`로 `User` 행을 `SELECT ... FOR UPDATE`로 잠가 순서대로 실행한다(계좌 채번, 매수분 sequence, `UserBalance` 중복 방지).

## 자주 나오는 하위 흐름

여러 엔드포인트에서 같은 흐름을 부르는 경우, 자세한 다이어그램은 한 곳에만 그리고 나머지에서는 그 호출만 표시한다.

| 하위 흐름 | 자세한 다이어그램 | 부르는 엔드포인트 |
|---|---|---|
| `SecurityRefresher.refresh(security)` (종목별 배당·분할·시세 온라인 갱신, KIS 호출) | [daily-security.md](./daily-security.md#get-daily-securities) | `GET /daily-securities`, `GET /dividends`, `POST /balance`, `GET /balance/dividends`, `GET /balance/dividend-metrics`, `GET /balance/returns`, `GET /balance/monthly` |
| `KisClient.withToken` (KIS 토큰 재사용·만료 시 재발급) | [daily-security.md](./daily-security.md#하위-흐름-kisclientwithtoken) | `SecurityRefresher`를 거치는 모든 엔드포인트 |
| `DividendHistoryCalculator.calculate` (배당금 내역 계산) | [balance.md](./balance.md#get-balancedividends) | `GET /balance/dividends`, `GET /balance/returns`, `GET /balance/monthly` (뒤의 둘은 이미 읽은 매수분을 넘겨 `findByUser`를 한 번만 실행) |
| `AuthService.findOrCreateOauthUser` (Google 사용자 찾기·가입, `GoogleStrategy.validate`에서 호출) | [auth.md](./auth.md#하위-흐름-authservicefindorcreateoauthuser-googlestrategyvalidate에서-호출) | `GET /auth/google/callback` |
| `AccountWriter.resolve` (매수·매도 계좌 결정) | [balance.md](./balance.md#post-balance) | `POST /balance`, `POST /balance/sale/bulk`, `POST /balance/toss`·`kis`·`kiwoom` |
| `PurchaseWriter.sell` / `sellLifo` (매도 처리) | [balance.md](./balance.md#post-balancesale), [balance.md](./balance.md#post-balancesalebulk) | `POST /balance/sale`, `POST /balance/sale/bulk`, `POST /balance/toss`·`kis`·`kiwoom` |

## 외부 API

api 앱이 직접 부르는 외부 API는 셋이다.

- **Google OAuth** (`passport-google-oauth20`): `/auth/google`, `/auth/google/callback`.
- **KIS(한국투자증권) Open API** (`KisClient`): `SecurityRefresher`를 거쳐 국내 배당일정, 국내·해외 일별 시세를 받는다. 토큰은 `client_token`(`clientType = KIS`)에 저장해 재사용한다.
- **브라우저 푸시 서비스** (`WebPushClient`, FCM·Mozilla·WNS·Apple): `POST /notifications/test`.

Toss·한국투자증권·키움 거래내역 일괄 등록(`POST /balance/toss`·`kis`·`kiwoom`)은 프론트가 보낸 거래내역 본문을 쓰며, 증권사 API를 호출하지 않는다. Massive·data.go.kr·Toss 종목 목록은 batch 전용이다.

## Mermaid 문법 검증

모든 다이어그램은 `@mermaid-js/mermaid-cli`(`mmdc`)로 렌더링해 문법을 확인했다.
