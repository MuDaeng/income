# AuthController (`/auth`)

`apps/api/src/auth/restapi/auth.controller.ts` → `AuthService` (`auth.service.ts`)

- JWT 발급·검증은 `TokenProvider`(`libs/common/src/auth/token.provider.ts`)만 한다. access token과 refresh token은 서로 다른 secret으로 서명한다.
- refresh token은 httpOnly cookie `refreshToken`(`path: /auth`)에 담긴다. cookie 쓰기는 `RefreshTokenContext.setRefreshTokenCookie`가 하며, 모든 요청에서 `RefreshTokenContextMiddleware`가 연 `AsyncLocalStorage` 컨텍스트의 `res`를 쓴다.
- 로그인 세션은 `Token` 행 하나(기기마다 1행)다.
- `/auth/google`, `/auth/google/callback`, `/auth/access`, `/auth/reissue`는 `@Throttle(AUTH_THROTTLE)`: IP당 분당 10회. `/auth/me`는 기본(분당 100회).
- Guard·Strategy(`AuthGuard('google')`/`GoogleStrategy`/`OAuthStateStore`, `RefreshTokenGuard`, `AuthGuard('jwt')`)와 `ThrottlerGuard`, `RefreshTokenContextMiddleware`는 다이어그램에 그리지 않는다. 그 흐름과 실패 응답(401·429)은 [README](./README.md#공통-요청-흐름)와 각 엔드포인트 설명에 글로 적는다.

## GET /auth/google

Google 로그인을 시작한다. passport가 로그인 CSRF 방지용 state를 만들어 cookie에 넣고 Google 로그인 페이지로 리다이렉트한다. 컨트롤러 메서드 본문은 실행되지 않는다.

- 인증: 없음 (`AuthGuard('google')`가 Google 로그인으로 보냄)
- 요청 제한: `AUTH_THROTTLE` (IP당 분당 10회)
- 응답: 302 Google 인증 URL

`AuthGuard('google')`(passport-oauth2)가 code가 없는 요청을 인증 시작으로 보고, `OAuthStateStore.store`가 `randomBytes(24)`로 state를 만들어 httpOnly `oauthState` cookie(SameSite=Lax, `path: /auth/google`, 10분)에 넣은 뒤 Google 인증 URL(client_id, redirect_uri, scope email·profile, state)로 302 리다이렉트한다. Guard 안에서 응답이 끝나므로 Controller·Service가 없어 다이어그램은 사용자와 Google 사이의 리다이렉트만 그린다.

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AuthController
    participant G as Google OAuth
    C->>AC: GET /auth/google
    Note over C,AC: AuthGuard('google')가 state cookie를 넣고 302로 Google 인증 URL로 보낸다. googleLogin() 본문은 실행되지 않는다
    AC-->>C: 302 Location: Google 인증 URL (state 포함, Set-Cookie oauthState)
    C->>G: 사용자가 Google에서 로그인·동의
    G-->>C: 302 GET /auth/google/callback?code&state
```

## GET /auth/google/callback

Google 로그인 callback. state를 검증하고 Google에서 프로필을 받아 사용자를 찾거나 만든 뒤, access/refresh token을 발급해 `Token` 행으로 저장하고 refresh token을 cookie로 내려준 뒤 프론트엔드 `/auth/callback`으로 리다이렉트한다.

- 인증: 없음 (`AuthGuard('google')`의 OAuth 처리, 컨트롤러는 `@GoogleUser()`로 `User`를 받음)
- 요청 제한: `AUTH_THROTTLE` (IP당 분당 10회)
- 응답: 302 `{frontendUrl}/auth/callback` (`@Redirect()` + `{ url }`), `Set-Cookie: refreshToken`
- 예외: state 불일치 401, Google 계정에 이메일 없음 401 (둘 다 Guard·Strategy에서)

다이어그램 앞의 OAuth 처리: `OAuthStateStore.verify`가 `oauthState` cookie를 읽어 지우고 query의 state와 상수 시간 비교(불일치 401) → passport-oauth2가 code를 Google access token으로 교환 → passport-google-oauth20이 프로필 조회 → `GoogleStrategy.validate`(이메일 없으면 401)가 `AuthService.findOrCreateOauthUser`를 불러 `User`를 찾거나 만든다. 그 `User`가 `req.user`가 되어 `@GoogleUser()`로 컨트롤러에 들어간다. 메인 다이어그램은 컨트롤러부터 그리고, `findOrCreateOauthUser`의 내부는 아래 하위 흐름에 따로 그린다.

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AuthController
    participant AS as AuthService
    participant TR as TokenRepository
    participant TP as TokenProvider
    participant URR as UserRuleRepository
    participant RTC as RefreshTokenContext
    participant DB as MySQL
    Note over C,AS: Guard 단계(GoogleStrategy.validate)에서 AuthService.findOrCreateOauthUser가 먼저 호출되어 User를 만든다 (아래 하위 흐름)
    C->>AC: GET /auth/google/callback?code&state → googleCallback(@GoogleUser user)
    AC->>AS: loginWithOauth(user)
    Note over AS,DB: @Transactional()
    AS->>TR: delete(userId, updatedAt 이전 now − jwtRefreshExpiresIn)
    TR->>DB: DELETE token WHERE userId = ? AND updatedAt 기준 만료된 행
    AS->>TP: createAccessToken(user.id)
    TP->>URR: find(where id = userId)
    URR->>DB: SELECT user_rule WHERE id = ?
    URR-->>TP: UserRule[]
    TP->>TP: jwtService.signAsync({ sub, rules }, access secret)
    TP-->>AS: accessToken
    AS->>TP: createRefreshToken(user.id)
    TP->>TP: jwtService.signAsync({ sub }, refresh secret, jwtid = randomUUID())
    TP-->>AS: refreshToken
    AS->>TR: save(create({ userId, accessToken, refreshToken }))
    TR->>DB: INSERT token
    AS->>RTC: setRefreshTokenCookie(refreshToken)
    RTC->>RTC: store().res.cookie(refreshToken, httpOnly, SameSite=Lax, path /auth, maxAge)
    AS-->>AC: { url: frontendUrl/auth/callback }
    AC-->>C: 302 Location: {frontendUrl}/auth/callback (Set-Cookie refreshToken)
```

### 하위 흐름: AuthService.findOrCreateOauthUser (GoogleStrategy.validate에서 호출)

`GoogleStrategy.validate`가 Google 프로필의 이메일로 부른다. 이미 가입한 사용자면 그 `User`를, 아니면 `User`·`Oauth`·`UserRule(USER)`를 한 트랜잭션에 저장하고 새 `User`를 돌려준다. 돌려준 `User`가 `req.user`가 된다.

```mermaid
sequenceDiagram
    participant AS as AuthService
    participant OR as OauthRepository
    participant UR as UserRepository
    participant URR as UserRuleRepository
    participant DB as MySQL
    AS->>AS: findOrCreateOauthUser(GOOGLE, email)
    Note over AS,DB: @Transactional()
    AS->>OR: findOne(where type·name, relations user)
    OR->>DB: SELECT oauth JOIN user WHERE type = GOOGLE AND name = email
    OR-->>AS: Oauth 또는 null
    alt 이미 가입
        AS-->>AS: oauth.user 반환
    else 새 사용자
        AS->>UR: save(create())
        UR->>DB: INSERT user
        AS->>OR: save(create({ user, type, name }))
        OR->>DB: INSERT oauth
        AS->>URR: save(create({ id: user.id, rule: USER }))
        URR->>DB: INSERT user_rule
        AS-->>AS: 새 User 반환
    end
```

## POST /auth/access

로그인 직후 cookie의 refresh token으로 access token을 발급한다. refresh token은 그대로 두고 `Token` 행의 access token만 바꾼다.

- 인증: refresh token 쿠키 (`RefreshTokenGuard`가 cookie를 `TokenProvider.verifyRefreshToken`으로 검증하고 token과 `sub`를 `RefreshTokenContext`에 넣는다. 없거나 유효하지 않으면 401)
- 요청 제한: `AUTH_THROTTLE` (IP당 분당 10회)
- 응답: 200 `{ accessToken }` (`@HttpCode(200)`)
- 예외: DB에 없는 token 또는 sub 불일치 401 (서비스). cookie 없음·검증 실패 401은 Guard

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AuthController
    participant AS as AuthService
    participant RTC as RefreshTokenContext
    participant TP as TokenProvider
    participant TR as TokenRepository
    participant URR as UserRuleRepository
    participant DB as MySQL
    C->>AC: POST /auth/access (Cookie refreshToken) → access()
    AC->>AS: issueAccessToken()
    Note over AS,DB: @Transactional()
    AS->>AS: findTokenInContext()
    AS->>RTC: getRefreshToken(), getSub()
    RTC-->>AS: refreshToken, sub
    AS->>TR: findOne(where refreshToken)
    TR->>DB: SELECT token WHERE refreshToken = ?
    TR-->>AS: Token 또는 null
    alt Token 없음 또는 token.userId ≠ sub
        AS-->>C: 401 등록되지 않은 refresh token입니다.
    end
    AS->>TP: createAccessToken(token.userId)
    TP->>URR: find(where id = userId)
    URR->>DB: SELECT user_rule WHERE id = ?
    URR-->>TP: UserRule[]
    TP->>TP: jwtService.signAsync({ sub, rules }, access secret, jwtAccessExpiresIn)
    TP-->>AS: accessToken
    AS->>TR: save(token) (accessToken 교체)
    TR->>DB: UPDATE token SET accessToken = ?
    AS-->>AC: { accessToken }
    AC-->>C: 200 { accessToken }
```

## POST /auth/reissue

access token 만료 시 재발급한다(refresh token rotation). 그 세션의 `Token` 행만 새 access/refresh token으로 바꾸고 refresh token cookie도 교체한다. 이전 refresh token은 테이블에서 사라져 다시 쓸 수 없다.

- 인증: refresh token 쿠키 (`RefreshTokenGuard`가 cookie를 `TokenProvider.verifyRefreshToken`으로 검증하고 token과 `sub`를 `RefreshTokenContext`에 넣는다. 없거나 유효하지 않으면 401)
- 요청 제한: `AUTH_THROTTLE` (IP당 분당 10회)
- 응답: 200 `{ accessToken }`, `Set-Cookie: refreshToken` (새 값)
- 예외: DB에 없는 token 또는 sub 불일치 401 (서비스). cookie 없음·검증 실패 401은 Guard

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AuthController
    participant AS as AuthService
    participant RTC as RefreshTokenContext
    participant TP as TokenProvider
    participant TR as TokenRepository
    participant URR as UserRuleRepository
    participant DB as MySQL
    C->>AC: POST /auth/reissue (Cookie refreshToken) → reissue()
    AC->>AS: reissueTokens()
    Note over AS,DB: @Transactional()
    AS->>AS: findTokenInContext()
    AS->>RTC: getRefreshToken(), getSub()
    RTC-->>AS: refreshToken, sub
    AS->>TR: findOne(where refreshToken)
    TR->>DB: SELECT token WHERE refreshToken = ?
    TR-->>AS: Token 또는 null
    alt Token 없음 또는 token.userId ≠ sub
        AS-->>C: 401 등록되지 않은 refresh token입니다.
    end
    AS->>TP: createAccessToken(token.userId)
    TP->>URR: find(where id = userId)
    URR->>DB: SELECT user_rule WHERE id = ?
    URR-->>TP: UserRule[]
    TP->>TP: jwtService.signAsync({ sub, rules }, access secret, jwtAccessExpiresIn)
    TP-->>AS: accessToken
    AS->>TP: createRefreshToken(token.userId)
    TP->>TP: jwtService.signAsync({ sub }, refresh secret, jwtid = randomUUID())
    TP-->>AS: refreshToken
    AS->>TR: save(token) (accessToken·refreshToken 교체)
    TR->>DB: UPDATE token SET accessToken = ?, refreshToken = ?
    AS->>RTC: setRefreshTokenCookie(token.refreshToken)
    RTC->>RTC: store().res.cookie(refreshToken, httpOnly, path /auth)
    AS-->>AC: { accessToken }
    AC-->>C: 200 { accessToken } (Set-Cookie refreshToken)
```

## GET /auth/me

Bearer access token의 사용자를 DB에서 조회해 돌려준다.

- 인증: JWT(Bearer)
- 요청 제한: 기본 (IP당 분당 100회)
- 응답: 200 `MeResponse` (`auth/restapi/dto/me.dto.ts`: `id`, `createdAt`, `updatedAt`)
- 예외: 삭제된 사용자 401 (서비스)

```mermaid
sequenceDiagram
    participant C as Client
    participant AC as AuthController
    participant AS as AuthService
    participant UR as UserRepository
    participant DB as MySQL
    C->>AC: GET /auth/me (Authorization: Bearer) → me(@CurrentUser user)
    AC->>AS: getMe(user)
    AS->>UR: findOneBy({ id: user.id })
    UR->>DB: SELECT user WHERE id = ?
    UR-->>AS: User 또는 null
    alt 사용자 없음
        AS-->>C: 401 존재하지 않는 사용자입니다.
    end
    AS->>AS: { id, createdAt, updatedAt }만 담음
    AS-->>AC: MeResponse
    AC-->>C: 200 MeResponse
```
