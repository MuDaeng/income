# AuthController (`/auth`)

`apps/api/src/auth/restapi/auth.controller.ts` → `AuthService` (`auth.service.ts`)

- JWT 발급·검증은 `TokenProvider`(`libs/common/src/auth/token.provider.ts`)만 한다. access token과 refresh token은 서로 다른 secret으로 서명한다.
- refresh token은 httpOnly cookie `refreshToken`(`path: /auth`)에 담긴다. cookie 쓰기는 `RefreshTokenContext.setRefreshTokenCookie`가 하며, 모든 요청에서 `RefreshTokenContextMiddleware`가 연 `AsyncLocalStorage` 컨텍스트의 `res`를 쓴다.
- 로그인 세션은 `Token` 행 하나(기기마다 1행)다.
- `/auth/google`, `/auth/google/callback`, `/auth/access`, `/auth/reissue`는 `@Throttle(AUTH_THROTTLE)`: IP당 분당 10회. `/auth/me`는 기본(분당 100회).

## GET /auth/google

Google 로그인을 시작한다. passport가 로그인 CSRF 방지용 state를 만들어 cookie에 넣고 Google 로그인 페이지로 리다이렉트한다. 컨트롤러 메서드 본문은 실행되지 않는다.

- 인증/권한: 없음 (`AuthGuard('google')`)
- 속도 제한: `AUTH_THROTTLE` (분당 10회)
- 응답: 302 Google 인증 URL

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant GG as AuthGuard(google)/GoogleStrategy
    participant OS as OAuthStateStore
    participant AC as AuthController
    participant G as Google OAuth
    C->>TG: GET /auth/google
    alt IP당 한도 초과 (AUTH_THROTTLE 10회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>GG: canActivate
    GG->>GG: passport-oauth2 authenticate (code 없음 → 인증 시작)
    GG->>OS: store(req, cb)
    OS->>OS: randomBytes(24) → state
    OS->>OS: res.cookie(oauthState, httpOnly, SameSite=Lax, path /auth/google, 10분)
    OS-->>GG: cb(null, state)
    GG-->>C: 302 Location: Google 인증 URL (client_id, redirect_uri, scope email·profile, state)
    Note over GG,AC: 리다이렉트로 응답이 끝나므로 AuthController.googleLogin()은 실행되지 않는다
    C->>G: 사용자가 Google에서 로그인·동의
    G-->>C: 302 GET /auth/google/callback?code&state
```

## GET /auth/google/callback

Google 로그인 callback. state를 검증하고 Google에서 프로필을 받아 사용자를 찾거나 만든 뒤, access/refresh token을 발급해 `Token` 행으로 저장하고 refresh token을 cookie로 내려준 뒤 프론트엔드 `/auth/callback`으로 리다이렉트한다.

- 인증/권한: 없음 (`AuthGuard('google')`, 컨트롤러는 `@GoogleUser()`로 `User`를 받음)
- 속도 제한: `AUTH_THROTTLE` (분당 10회)
- 응답: 302 `{frontendUrl}/auth/callback` (`@Redirect()` + `{ url }`), `Set-Cookie: refreshToken`
- 예외: state 불일치 401, Google 계정에 이메일 없음 401

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as RefreshTokenContextMiddleware
    participant TG as ThrottlerGuard
    participant GG as AuthGuard(google)/GoogleStrategy
    participant OS as OAuthStateStore
    participant G as Google OAuth
    participant AC as AuthController
    participant AS as AuthService
    participant OR as OauthRepository
    participant UR as UserRepository
    participant URR as UserRuleRepository
    participant TR as TokenRepository
    participant TP as TokenProvider
    participant RTC as RefreshTokenContext
    participant DB as MySQL
    C->>MW: GET /auth/google/callback?code&state (Cookie oauthState)
    MW->>MW: AsyncLocalStorage.run({ res })
    MW->>TG: next()
    alt IP당 한도 초과 (AUTH_THROTTLE 10회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>GG: canActivate
    GG->>OS: verify(req, state, cb)
    OS->>OS: req.cookies.oauthState 읽고 res.clearCookie(oauthState)
    OS->>OS: sameString(cookie, state) (timingSafeEqual)
    alt cookie 없음 / state 불일치
        OS-->>GG: cb(null, false, OAuth state가 일치하지 않습니다.)
        GG-->>C: 401 Unauthorized
    end
    OS-->>GG: cb(null, true)
    GG->>G: code → access token 교환 (passport-oauth2)
    G-->>GG: accessToken
    GG->>G: 사용자 프로필 조회 (passport-google-oauth20)
    G-->>GG: Profile
    GG->>GG: GoogleStrategy.validate(accessToken, refreshToken, profile)
    alt profile.emails[0] 없음
        GG-->>C: 401 Google 계정에 이메일이 없습니다.
    end
    GG->>AS: findOrCreateOauthUser(GOOGLE, email)
    Note over AS,DB: @Transactional()
    AS->>OR: findOne(where type·name, relations user)
    OR->>DB: SELECT oauth JOIN user WHERE type = GOOGLE AND name = email
    OR-->>AS: Oauth 또는 null
    alt 이미 가입
        AS-->>GG: oauth.user
    else 새 사용자
        AS->>UR: save(create())
        UR->>DB: INSERT user
        AS->>OR: save(create({ user, type, name }))
        OR->>DB: INSERT oauth
        AS->>URR: save(create({ id: user.id, rule: USER }))
        URR->>DB: INSERT user_rule
        AS-->>GG: User
    end
    GG->>AC: googleCallback(@GoogleUser user)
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

## POST /auth/access

로그인 직후 cookie의 refresh token으로 access token을 발급한다. refresh token은 그대로 두고 `Token` 행의 access token만 바꾼다.

- 인증/권한: refresh token cookie (`RefreshTokenGuard`)
- 속도 제한: `AUTH_THROTTLE` (분당 10회)
- 응답: 200 `{ accessToken }` (`@HttpCode(200)`)
- 예외: cookie 없음·검증 실패·DB에 없는 token 401

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as RefreshTokenContextMiddleware
    participant TG as ThrottlerGuard
    participant RG as RefreshTokenGuard
    participant AC as AuthController
    participant AS as AuthService
    participant RTC as RefreshTokenContext
    participant TP as TokenProvider
    participant TR as TokenRepository
    participant URR as UserRuleRepository
    participant DB as MySQL
    C->>MW: POST /auth/access (Cookie refreshToken)
    MW->>MW: AsyncLocalStorage.run({ res })
    MW->>TG: next()
    alt IP당 한도 초과 (AUTH_THROTTLE 10회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>RG: canActivate
    RG->>RG: req.cookies.refreshToken
    alt cookie 없음
        RG-->>C: 401 refresh token이 없습니다.
    end
    RG->>TP: verifyRefreshToken(refreshToken)
    TP->>TP: jwtService.verifyAsync(refresh secret)
    alt 서명·만료 오류
        TP-->>C: 401 유효하지 않은 refresh token입니다.
    end
    TP-->>RG: { sub }
    RG->>RTC: set(refreshToken, sub)
    RG->>AC: access()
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

- 인증/권한: refresh token cookie (`RefreshTokenGuard`)
- 속도 제한: `AUTH_THROTTLE` (분당 10회)
- 응답: 200 `{ accessToken }`, `Set-Cookie: refreshToken` (새 값)
- 예외: cookie 없음·검증 실패·DB에 없는 token 401

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as RefreshTokenContextMiddleware
    participant TG as ThrottlerGuard
    participant RG as RefreshTokenGuard
    participant AC as AuthController
    participant AS as AuthService
    participant RTC as RefreshTokenContext
    participant TP as TokenProvider
    participant TR as TokenRepository
    participant URR as UserRuleRepository
    participant DB as MySQL
    C->>MW: POST /auth/reissue (Cookie refreshToken)
    MW->>MW: AsyncLocalStorage.run({ res })
    MW->>TG: next()
    alt IP당 한도 초과 (AUTH_THROTTLE 10회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>RG: canActivate
    RG->>RG: req.cookies.refreshToken
    alt cookie 없음
        RG-->>C: 401 refresh token이 없습니다.
    end
    RG->>TP: verifyRefreshToken(refreshToken)
    TP->>TP: jwtService.verifyAsync(refresh secret)
    alt 서명·만료 오류
        TP-->>C: 401 유효하지 않은 refresh token입니다.
    end
    TP-->>RG: { sub }
    RG->>RTC: set(refreshToken, sub)
    RG->>AC: reissue()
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

- 인증/권한: Bearer access token (`AuthGuard('jwt')`)
- 속도 제한: 기본 (분당 100회)
- 응답: 200 `MeResponse` (`auth/restapi/dto/me.dto.ts`: `id`, `createdAt`, `updatedAt`)
- 예외: 토큰 오류 401, 삭제된 사용자 401

```mermaid
sequenceDiagram
    participant C as Client
    participant TG as ThrottlerGuard
    participant JG as AuthGuard(jwt)/JwtStrategy
    participant AC as AuthController
    participant AS as AuthService
    participant UR as UserRepository
    participant DB as MySQL
    C->>TG: GET /auth/me (Authorization: Bearer)
    alt IP당 한도 초과 (기본 100회/분)
        TG-->>C: 429 Too Many Requests
    end
    TG->>JG: canActivate
    JG->>JG: Bearer 토큰 추출, access secret으로 verify (만료 포함)
    alt 토큰 없음 / 서명·만료 오류
        JG-->>C: 401 Unauthorized
    end
    JG->>JG: JwtStrategy.validate(payload) → AuthUser { id, rules }
    JG->>AC: me(@CurrentUser user)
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
