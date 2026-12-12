# Auth

Feature folder `apps/api/src/auth/` (`AuthModule`). Entities `[Oauth, User, Token]`, plus `UserRule`.

## Flow

1. `GET /auth/google` → Google → `GET /auth/google/callback`.
   - The handler takes the Google user with `@GoogleUser()` (`auth/restapi/google-user.decorator.ts`, the `User` returned by `GoogleStrategy.validate`).
   - `AuthService.loginWithOauth` saves both tokens as a new `Token` row: one row per login session/device (auto-increment `id`, `userId` → `User`), so logging in on a phone keeps the PC logged in.
   - It first deletes this user's rows not updated for `JWT_REFRESH_EXPIRES_IN`, since there is no logout endpoint (the batch `expired-tokens` job also cleans them up; see `batch.md`).
   - Sets the refresh token as an httpOnly `refreshToken` cookie (`path: /auth`) and returns `{ url: ${FRONTEND_URL1}/auth/callback }` for `@Redirect()`.
2. The frontend calls `POST /auth/access` with credentials: `AuthService.issueAccessToken` looks the refresh token up in `Token` and returns a new access token in the body (also stored in `Token`). The refresh token is unchanged.
3. The frontend sends `Authorization: Bearer <accessToken>`.
   - Routes are protected with `@UseGuards(AuthGuard('jwt'))` (`JwtStrategy`, access secret).
   - The handler takes the user with `@CurrentUser()` (`auth/restapi/current-user.decorator.ts`, gives `AuthUser` = `{ id, rules }`) and passes it to the service.
   - E.g. `GET /auth/me` → `AuthService.getMe`, which returns `MeResponse` (`auth/restapi/dto/me.dto.ts`) = `{ id, createdAt, updatedAt }`.
   - An expired access token gets 401.
4. On 401, the frontend calls `POST /auth/reissue` with credentials: `AuthService.reissueTokens` looks the refresh token up in `Token` (missing, or `userId` ≠ the token's `sub` → 401), replaces that row's access + refresh pair in place (other devices' rows untouched), resets the `refreshToken` cookie, and returns `{ accessToken }`. The old refresh token is unusable afterwards (rotation).

`/auth/access` and `/auth/reissue` are separate on purpose (see `CLAUDE.md`). Both use `@HttpCode(200)`.

## Saving a new Google user

`AuthService.findOrCreateOauthUser`, in one `@Transactional()` method:

- `Oauth → User` is a unidirectional `@ManyToOne` (`User` has no `oauth` property), so there is no cascade from `User`. Save the `User` first (`userRepository.save`), then save `Oauth` with `user` set (`oauthRepository.save`).
- `Oauth` has a composite PK (`id` = the user's id, doubling as the `@JoinColumn` to `User`, + `type` enum).
- Saves a `USER` `UserRule` row in the same transaction.

## Refresh-token context

`auth/restapi/refresh-token.context.ts` holds `RefreshTokenContext` and `RefreshTokenContextMiddleware` together, because the middleware must open the file-private `AsyncLocalStorage`.

- The middleware opens a per-request store (applied to all routes in `AuthModule.configure`).
- `@UseGuards(RefreshTokenGuard)` (`auth/restapi/refresh-token.guard.ts`) reads the `refreshToken` cookie, verifies it (missing/expired/invalid → 401), and stores the token and its `sub` (user id).
- Services read them with `RefreshTokenContext.getRefreshToken()` / `getSub()` instead of taking them as parameters, and set the cookie with `RefreshTokenContext.setRefreshTokenCookie(token)`.
- `AuthModule` exports `RefreshTokenContext` and `RefreshTokenGuard` for other feature modules.

## Google OAuth state (login CSRF protection)

- `GoogleStrategy` passes `store: new OAuthStateStore()` (`auth/restapi/oauth-state.store.ts`).
- There is no express-session, so the state goes in an httpOnly `oauthState` cookie (`path: /auth/google`, 10 min, SameSite=Lax so it rides the top-level redirect back from Google).
- `verify` compares it with the `state` query in constant time and clears it; mismatch → 401.
- passport picks the call shape by method arity, so keep `store(req, cb)` at 2 and `verify(req, state, cb)` at 3 parameters (hence the `as unknown as StateStore` cast).

## User rules (roles)

- `UserRule` (`libs/common/src/user/user-rule.entity.ts`, table `user_rule`, composite PK `id` (= User id, FK cascade) + `rule` enum `Rule.USER`/`Rule.ADMIN`) holds a user's roles.
- `AuthService.findOrCreateOauthUser` saves a `USER` row for every new Google user in the same transaction as `User`/`Oauth`. Users created before this have no rows (rules `[]`).
- `TokenProvider.createAccessToken` reads the user's `UserRule` rows and signs `{ sub, rules }` (refresh tokens carry only `sub`), so `AuthUser` is `{ id, rules }` (`rules ?? []` for older tokens). Role changes apply from the next `/auth/access` or `/auth/reissue`.
- Admins are granted only in the DB: `INSERT INTO user_rule (id, rule) VALUES (<userId>, 'admin');`. See `admin.md`.

## JWT signing

- JWTs are signed only through `TokenProvider` (`libs/common/src/auth/token.provider.ts`, from `TokenModule`), which passes the access/refresh secret per call. `JwtModule.register({})` has no default secret.
- `AuthModule` imports and re-exports `TokenModule` so `RefreshTokenGuard` resolves in other modules.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` must differ. `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` are in seconds.

## Cookies and redirects

- The refresh cookie is `secure` when `NODE_ENV=production`.
- The Google callback URL is `API_URL + GOOGLE_CALLBACK_URI` (`/auth/google/callback`) and must be registered in Google Cloud Console.
- `API_URL` is the API's public origin: `http://localhost:8080` locally, `https://api.mudaeng.online` in production.
- `FRONTEND_URL1` / `FRONTEND_URL2` are the CORS origins (e.g. `https://www.mudaeng.online` / `https://mudaeng.online`); `FRONTEND_URL1` is also the post-login redirect target.

## Changing the `Token` table

Changing `Token`'s PK/columns with existing rows breaks `synchronize` (e.g. the move from one-row-per-user added `userId` NOT NULL → existing rows got 0 → FK failure, the app won't boot). Empty `token` first (`DELETE FROM token;`, everyone logs in again once). An emptied table recovers even after a failed boot.

## Rate limits

`/auth/google`, `/auth/google/callback`, `/auth/access`, `/auth/reissue` use `@Throttle(AUTH_THROTTLE)` (see `rate-limit.md`).
