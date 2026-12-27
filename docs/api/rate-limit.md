# Rate limiting

`@nestjs/throttler`.

- `ApiModule` registers `ThrottlerModule.forRoot(THROTTLER_OPTIONS)` and a global `ThrottlerGuard` (`APP_GUARD`). This is infrastructure like `DatabaseModule`, so it sits in `ApiModule`.
- Limits live in `apps/api/src/rate-limit.ts`:
  - 100 req/min per IP by default.
  - `@Throttle(AUTH_THROTTLE)` (10/min) on `/auth/google`, `/auth/google/callback`, `/auth/access`, `/auth/reissue`.
  - `@Throttle(PRICE_THROTTLE)` (30/min) on `GET /daily-securities` and `GET /dividends`, which are public and trigger external refreshes.
  - `@Throttle(NOTIFICATION_TEST_THROTTLE)` (5/min) on `POST /notifications/test`, which calls external push services.
- Over the limit → 429.
- The tracker is `req.ip`, which is the real client IP only because of `trust proxy 1` in `main.ts`.
- Storage is in memory (one pm2 process).
- Test: `apps/api/test/rate-limit.spec.ts`.
