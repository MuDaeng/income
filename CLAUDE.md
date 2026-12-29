# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. It keeps only rules, pitfalls and decisions that the code does not show. See also `AGENTS.md` (NestJS 12 specifics: first-party packages to prefer, ESM rules).

## API reference (`docs/api/`)

Per-API behaviour lives in `docs/api/`. Read only the files your task needs, and update the matching file when you change an API's behaviour or response shape. Sequence diagrams are in `docs/sequence/`.

- `batch.md`: batch job schedule and behaviour, `BatchHistory`, `--run=` jobs and backfills
- `external-clients.md`: Toss, Massive, data.go.kr and KIS clients, their endpoints and limits
- `securities.md`: security search, `/daily-securities`, `GET /dividends`, `SecurityRefresher` online refresh, ex-dividend dates
- `stock-splits.md`: `StockSplit`, share-count conversion rules per endpoint, selling after a split, collection, limits
- `accounts.md`: `Account` entity and API, account resolution (`AccountWriter.resolve`)
- `purchases.md`: `POST /balance`, sell and bulk sell, sale price and realized profit, `/balance/purchases` list/edit/delete/move, purchase exchange rate, `PurchaseBalanceResponse`
- `broker-import.md`: Toss, KIS and Kiwoom bulk imports, stock lending
- `dividends.md`: `/balance/dividends`, pre-tax and after-tax, tax-free dividends, `/balance/dividend-metrics`, `/balance/dividend-forecast` (12-month forecast), `/dividend-goal`
- `returns.md`: `/balance/returns`, real return (reinvestment), cumulative split, `/balance/monthly`
- `capital-gains.md`: `/balance/capital-gains` overseas capital gains tax estimate, its rules, sources and limits
- `auth.md`: login flow, refresh-token context, OAuth state, user rules, JWT signing
- `admin.md`: admin API
- `request-log.md`: `RequestLog` per-request log (what is and is not recorded, `userId` source), 90-day cleanup
- `rate-limit.md`: throttler settings
- `expense-transactions.md`: `/expense-transactions` Banksalad expense import (period replace), list, kind edit, monthly summary and tax-reserve fill items
- `notifications.md`: `/notifications` web push consent and subscriptions, allowed push hosts, sending rules, dividend and batch-failure notifications, VAPID keys
- `tax-reserve.md`: `/tax-reserve` tax reserve estimate (income tax to set aside, money left each month), occupation/expense-rate/tax tables and their sources, financial income sum

## Commands

- `npm run start` / `npm run start:dev`: run the `api` app (Nest CLI, rspack builder). Listens on `PORT` (default 8080); Swagger UI at `/api-docs` (not served when `NODE_ENV=production`).
- `npm run build`: build to `dist/apps/api`; `npm run start:prod` runs the built output.
- `npm run build:batch` / `start:batch` / `start:batch:dev` / `start:batch:prod`: the `batch` app. One job now: `node dist/apps/batch/main --run=<job>` (job names in `docs/api/batch.md`).
- `npm run migration:run` / `migration:check` / `migration:generate -- <Name>`: apply pending migrations and check the schema, only check, or write a new one.
- `npm run lint`: oxlint, type-aware. `typescript/no-floating-promises` is an error, so await repository calls.
- `npm run typecheck`: `tsc` over `tsconfig.spec.json` (all of `apps/` and `libs/`, `src` and `test`). The root `tsconfig.json` has `"files": []`, so `tsc -p tsconfig.json` checks nothing.
- `npm test`: Vitest unit tests. Single file: `npx vitest run apps/api/test/balance/restapi/balance.service.spec.ts`; single test: add `-t "<name>"`.
- `npm run test:e2e`: `vitest.config.e2e.ts` (`**/*.e2e-spec.ts`, none yet). E2E boots the real `ApiModule`, so it needs a reachable MySQL.

A server on port 8080 may be the user's own dev server, so leave it running. Starting the API on another port also breaks Google login, because the callback URL (`API_URL + GOOGLE_CALLBACK_URI`) points at 8080.

### Tests

Tests sit in each project's `test/` folder, mirroring the `src/` path: `apps/api/src/balance/restapi/balance.service.ts` → `apps/api/test/balance/restapi/balance.service.spec.ts`. Import the code under test relatively through `src` (`../../../src/balance/restapi/balance.service.js`); shared code still comes from `@app/common`. The "only under `test/`" part is enforced by `libs/common/test/architecture.spec.ts`.

## Architecture

Nest monorepo (`nest-cli.json`, `monorepo: true`), ESM throughout (relative imports end in `.js`).

- `apps/api`: the HTTP API. `ApiModule` is the root. It imports `DatabaseModule`, the throttler (see `docs/api/rate-limit.md`) and one feature module per business area. It only imports feature modules; a feature's controllers and providers are declared in its own module, so `ApiModule` stays a list of areas.
- `apps/batch`: daily jobs, no HTTP. The `@Cron` entry layer is `apps/batch/src/scheduler/`; the app root keeps only `main.ts` and `batch.module.ts`.
- `apps/migration`: one-shot command that applies DB migrations and checks the schema against the entities (see TypeORM and database pitfalls). No server.
- `libs/common` (`@app/common`, path alias in `tsconfig.json`, resolved in Vitest via `resolve.tsconfigPaths`): entities grouped by domain, `DatabaseModule` (global `ConfigModule` loading `.env` + `config/db.config.ts`, and `TypeOrmModule.forRootAsync` for MySQL), external API clients, `TokenModule`/`TokenProvider`, the batch import fetchers and shared helpers. Code goes here only when the batch also uses it or it is generic; api-only code stays in `apps/api`.

### Feature folders

- Each business area gets its own folder and module under `apps/api/src/<feature>/` (e.g. `auth/` → `AuthModule`). Each feature module registers the entities it uses with its own `TypeOrmModule.forFeature([...])`.
- Feature folders follow the entity domains of `libs/common`: code working on entities from `libs/common/src/<domain>/` goes in `apps/api/src/<domain>/` and its one module (e.g. `DailySecurity` controllers sit flat in `security/`). Don't create a folder per entity. `admin/` is the one exception: it gathers admin features.
- The HTTP entry layer lives in `<feature>/restapi/`: controllers, services, guards, strategies, param decorators and `restapi/dto/`. The feature root keeps only `<feature>.module.ts`, the implementation layer (see Layers) and plain helpers.
- External API clients go in `libs/common/src/client/<name>/`, one folder and module per provider, with response types in `<name>.types.ts`. Feature modules import the client module from `@app/common`.

### Barrels in `libs/common`

The rules keep barrels in step with modules and avoid import cycles:

- A folder with a `*.module.ts` gets its own `index.ts` listing every file in that folder (e.g. `client/massive/index.ts`).
- That barrel is registered in the `index.ts` of the nearest ancestor folder that has one. A folder that holds only subfolders gets no `index.ts`, so its children register one level further up (`client/index.ts` → `./massive/index.js`, `src/index.ts` → `./client/index.js`).
- Files in a folder without a module go in the `index.ts` of the top-level folder under `src/` that contains them (e.g. `config/index.ts`, `client/client-token.entity.ts` → `client/index.ts`).
- `src/index.ts` only re-exports the top-level folder barrels plus root-level files (`common.module.ts`, `database.module.ts`). Apps import everything from `@app/common`.
- Inside `libs/common`, import with relative paths to the file (e.g. `../../config/kis.config.js`), not `@app/common` or a barrel: the library importing its own barrel creates import cycles.

### Shared helpers

Reuse these instead of writing a private copy in a feature file.

- `libs/common/src/base/`:
  - `iso-date.ts`: all 'YYYY-MM-DD' / 'YYYY-MM' math (`addDays`, `addMonths`, `addYears`, `daysBetween`, `formatIsoDate`, `parseIsoDate`, `nextMonthFirst`, `lastDayOfMonth`, `isWeekend`, `toYmd`/`fromYmd`, `normalizeIsoDate`, `lastIndexOnOrBefore`, `todayUtc`, `todayIn`, `todayInSeoul`, `monthCount`, `monthsBetween`) and the time zone names `SEOUL_TIME_ZONE`/`US_EASTERN_TIME_ZONE`. Time zone string literals elsewhere in `src/` fail `architecture.spec.ts`.
  - `date-range.ts`: `isOrderedDateRange`, `isIsoDate`, `dateRangeFilter`, `YEAR_MONTH`/`isYearMonth` ('YYYY-MM' check for schemas).
  - `error-message.ts` (`errorMessage`), `sleep.ts`, `sum-decimals.ts` (`sumDecimals`), `upsert-in-chunks.ts` (`upsertInChunks`, 1,000 rows per `upsert`), `insert-in-chunks.ts` (`insertInChunks`, 1,000 rows per `insert`), both on `in-chunks.ts` (`forEachChunk`, `DB_WRITE_CHUNK`), `collection.ts` (`groupBy` → `Map<string, T[]>` in first-seen key order), `like-pattern.ts` (`escapeLike`, escapes `\ % _` for a `Like()` pattern), `kst-date-time.ts` (`parseKstDateTime`/`formatKstDateTime`, KST wall-clock `YYYY-MM-DDTHH:mm:ss` ↔ `Date` for `DATETIME` columns).
- `libs/common/src/security/`: `currency-decimal.ts` (`truncateByCurrency`, `toKrw`/`toUsd`, `truncateRate` = 6 decimals for exchange and percent rates, `parseKrwPrice`, `parseDecimalOrZero`), `isSupportedCurrency` (`currency.enum.ts`, KRW·USD), `split-conversion.ts` (`convertShares`, `convertPerShare`, `multiplyShares`, `dividendBasisDate`), `trading-day.ts` (`tradingDayBefore`, `usdSettlementDate`; get the calendar from `TradingDayReader`) and `dividend-cycle.ts` (`countPerYear`). `libs/common/src/balance/`: `dividend-entitlement.ts` (`isEntitled`), `dividend-payout.ts` (`entitledShares`, `dividendPayout`: the amount received from one dividend, before and after tax), `dividend-tax.ts`, `purchase-quantity.ts` (`quantityOn`) and `needs-refresh.ts` (`needsRefresh`).
- `apps/api`: `balance/holding.ts` `isHeldOn`, `balance/return-rate.ts` (`returnRate`, `percentOf`, `realReturn`), `balance/sale.ts` (sale price, realized profit), `security/price-date.ts` (`priceLookupDate`, `tradePriceLookupDate` for the close of a purchase/sale date, `krwPriceDate`, `usdPriceDate`), `security/stock-split.ts` (`formatShares`, rounding of converted shares) and `balance/purchase-basis.ts` (price and cost of purchase rows across splits; never multiply a stored `PurchaseDateBalance.amount` by a price of another date directly).

## Controllers and decorators

- Controllers only call services. A controller class holds only route handlers, and each handler passes request inputs to one service method and returns its result. Business logic, private helpers and repository or `TokenProvider` access belong in the service, which keeps controllers thin and testable through the service.
- Request inputs come only from parameter decorators (`@Body()`, `@Param()`, `@Query()`, user decorators). `@Req()`/`@Res()` are rejected by `architecture.spec.ts`. For redirects return `{ url }` with `@Redirect()`; cookies are set from the service via `RefreshTokenContext.setRefreshTokenCookie`.
- Validate request input with a Zod schema on the decorator: `@Body({ schema: xSchema }) body: XRequest`. The global `StandardSchemaValidationPipe` in `main.ts` returns 400 with per-field messages, and Swagger picks the schema up. E2E tests that build the app without `main.ts` must add `app.useGlobalPipes(new StandardSchemaValidationPipe())` themselves.
- Request schemas (`<name>.schema.ts`, type via `z.infer`) and response types (`*.dto.ts`) live together in `<feature>/restapi/dto/`; their tests mirror it (`apps/api/test/<feature>/restapi/dto/*.schema.spec.ts`).
- Fields shared by several balance schemas (`positiveDecimalString`, `unsignedDecimalString`, `lenientEnum`, `optionalAccountId`/`optionalAccountIdQuery`, `DECIMAL_STRING`, `isSaleDateNotBeforePurchaseDate`) live in `balance/restapi/dto/balance-fields.schema.ts`, not in one endpoint's schema.
- Decimal inputs are strings matching `DECIMAL_STRING`. In Zod 4 a `refine` still runs after a failed `regex`, so guard it before calling `new Decimal(value)`; otherwise invalid input turns into a 500.
- `@HttpCode(200)` on `POST` routes that don't create anything (`/auth/access`, `/auth/reissue`).
- Swagger: `@ApiTags('<feature>')` on the controller, `@ApiOperation({ summary: '<Korean description>' })` on each handler, `@ApiBearerAuth()` next to `AuthGuard('jwt')`, `@ApiCookieAuth(REFRESH_TOKEN_COOKIE)` next to `RefreshTokenGuard`.
- `@Transactional()` goes only on service methods; `@InjectRepository()` only in constructors.

### Authenticated user

Use the param decorator that matches the route's guard. A decorator used without its guard gives `undefined`.

| Guard on the route | Decorator | Value |
|---|---|---|
| `@UseGuards(AuthGuard('jwt'))` (Bearer access token) | `@CurrentUser()` | `AuthUser` (`{ id, rules }`) |
| `@UseGuards(AuthGuard('google'))` (Google callback) | `@GoogleUser()` | `User` from `GoogleStrategy.validate` |
| `@UseGuards(RefreshTokenGuard)` (refresh token cookie) | none; the service reads `RefreshTokenContext.getRefreshToken()` / `getSub()` | |

New custom param decorators:

- One per file, `<name>.decorator.ts`, in the feature's `restapi/` folder; a `PascalCase` const built with `createParamDecorator`, with an explicit return type, and a JSDoc line naming the guard it requires.
- Only extract a value from the request (usually what a guard/strategy put on `req.user`). Validation and DB access belong in the guard/strategy or the service.
- When a new guard type needs its user, add a new decorator rather than reusing one with a different shape (that is why `@GoogleUser()` exists next to `@CurrentUser()`).

### Date-range query params

Every new or changed endpoint with `from`/`to` ('YYYY-MM-DD') follows this policy (`GET /balance/dividends`, `/balance/returns`, `/daily-securities`), so the frontend can treat them alike:

- Both optional and inclusive: `from: z.iso.date().optional()`, `to: z.iso.date().optional()`.
- Order check with the shared helper: `.refine(isOrderedDateRange, DATE_RANGE_ERROR)` (`@app/common`). It compares only when both are present and valid; the error is '시작일은 종료일과 같거나 이전이어야 합니다.' on path `['from']`. Use `isIsoDate` instead of a local regex, and build the repository condition with `dateRangeFilter`.
- Omitted = unbounded on that side (future rows such as scheduled dividends included).
- When the endpoint needs a concrete date (a valuation date, e.g. `/balance/returns`), an omitted `to` = today (`todayInSeoul()`) and an omitted `from` = the whole history.
- Response: `from` is `string | null` (the input, null when omitted); `to` is always a `string`, the input or else today. On endpoints whose omitted `to` is unbounded (`/balance/dividends`, `/daily-securities`) only the response gets today; the query still has no upper bound.
- Exception: `/balance/monthly` takes required `YYYY-MM` months (≤ 120). Ask the user before making another endpoint deviate.

## Layers: Controller → Service → implementation layer → Repository / Client

Calls only point down. A controller calls services; a service calls implementation-layer classes (and may use repositories directly for its own logic); the implementation layer calls repositories and `@app/common` clients.

- A service does not inject another service. Logic that more than one service needs goes into an implementation-layer class (e.g. `PeriodReturnService` and `MonthlyBalanceService` use `DividendHistoryCalculator`, not `DividendHistoryService`).
- The implementation layer does not inject services. It may inject other implementation-layer classes, one way only.
- Implementation-layer classes are `@Injectable()` and named by role, not `*Service`: file `<name>.<role>.ts`, class `<Name><Role>`.

  | Role | Does | Examples |
  |---|---|---|
  | `Reader` | Repository reads only. `find*` returns null/empty when missing, `get*` throws | `DailyPriceReader`, `SecurityReader`, `PurchaseReader`, `AccountReader` |
  | `Writer` | Repository saves/updates/deletes, called inside the service's `@Transactional()` method | `PurchaseWriter`, `AccountWriter` |
  | `Fetcher` | Fetches from an external client and saves | `DailyPriceFetcher` (api); `DividendFetcher` (`libs/common`, api and batch); `SecurityFetcher`, `UsDailyPriceFetcher` (`libs/common`, batch) |
  | `Refresher` | Decides when to run fetchers | `SecurityRefresher` (api), `DomesticDividendRefresher` (`libs/common`) |
  | `Calculator` | Builds a computed result from readers | `DividendHistoryCalculator` |

- They live in the entity-domain feature folder and are registered in that module's `providers`. Other modules get only implementation-layer classes in `exports`; services are not exported.
- `libs/common` has no `*Service` classes either: nothing there is called by a controller, so its classes use the role names (`*Fetcher`, `TokenProvider`).
- In service tests that build a `Test.createTestingModule` with repository mocks, add the real readers/calculators to `providers` (they then use the same mocked repositories); mock only refreshers/fetchers and calculators the test replaces.

### No circular dependencies

Cycles between providers, modules or files are not allowed, because they hide the real dependency direction and break module init order. Remove a cycle by moving the shared logic down into an implementation-layer class both sides depend on (e.g. `DividendFetcher` is used by `SecurityRefresher`, which is used by `DividendService`). `forwardRef` and `ModuleRef` are rejected by `architecture.spec.ts`.

## Entities

- Entities that need `createdAt`/`updatedAt` extend `BaseTimeEntity` (`libs/common/src/base/base-time.entity.ts`, abstract, no `@Entity`).
  - It also holds `createdIp`/`updatedIp` (client IP of the request that created/last updated the row, null when the batch did). `RequestIpMiddleware` (api) puts `req.ip` in a request context and `RequestIpSubscriber` fills the columns, so never set them by hand. Use `upsertInChunks` instead of `repository.upsert`, even for one row: TypeORM fixes the columns an upsert overwrites before subscribers run, so a direct call leaves `updatedIp` stale. Don't return either column in a response (personal data).
- Column/property names are unprefixed (`id`, not `userId`; `name`, not `userName`): the entity/table already gives the context.
- User data tables use a natural composite PK starting with `userId` (e.g. `ExpenseTransaction` `(userId, occurredAt, sequence)`), not an auto-increment `id`, so the PK serves the per-user queries and the DB rejects duplicates. A position within a group is `sequence`, numbered from 1. Auto-increment `id` is only for `User` and for history/session tables without a natural key (`Token`, `BatchHistory`, `RequestLog`).
- A relation's `@JoinColumn` follows the same rule. Only when that name would collide with a different property of the entity (e.g. the entity has its own `id` and also references `User`), name it `<table name> + <property name>` in camelCase, e.g. `@JoinColumn({ name: 'userId' })`.
- Prices, quantities and money amounts use `@Column(decimalColumn)` (`DECIMAL(20, 6)`, no transformer) with TS type `string`; mysql2 returns DECIMAL as a string like `'123.450000'`, and converting to `number` loses precision.
  - Do all arithmetic with decimal.js (`import { Decimal } from 'decimal.js'`; the default import doesn't type-check under NodeNext). Accept inputs as `Decimal.Value`.
  - Before saving, truncate by the security's currency with `truncateByCurrency(value, security.currency)`: `KRW` → integer, `USD` → 6 decimals, always `ROUND_DOWN`, for money and quantities. Look the `Security` up in the service to get its currency. Exchange rates use `truncateRate` instead (KRW truncation would cut them to integers).
- Enum columns need `@Column({ type: 'enum', enum: X })`. A bare `@Column()` on an enum-typed property fails at startup with `Data type "undefined" ... is not supported`.
- Composite-FK join columns must name their target: `@JoinColumn([{ name: 'userId', referencedColumnName: 'userId' }, { name: 'securityId', referencedColumnName: 'securityId' }])`. Without `referencedColumnName`, TypeORM mapped both to `userId` (`Duplicate column name`).
- Relations are unidirectional by default: declare them only on the owning side (the side with the `@JoinColumn`). Add a bidirectional relation only when it is truly unavoidable, with a comment saying why.

## Data access

- All CRUD goes through TypeORM `Repository` methods (`find*`, `save`, `insert`, `update`, `delete`, ...), obtained by constructor injection with `@InjectRepository(Entity)`. The entity must be in a `TypeOrmModule.forFeature([...])` imported by that feature's module. One access path keeps transactions and test mocks working.
- Not used: `dataSource`/`manager` `getRepository`, custom repository classes, `EntityManager` CRUD, `createQueryBuilder`, raw `query()`. The last four forms are rejected by `architecture.spec.ts`.
- Transactions use `@Transactional()` from `typeorm-transactional` on a service method; injected repositories join the transaction automatically, and a thrown error rolls everything back. `dataSource.transaction(...)` and `QueryRunner` are not used.
  - Setup (already done): `initializeTransactionalContext()` in `main.ts` before `NestFactory.create`, and `addTransactionalDataSource` in `DatabaseModule`'s `dataSourceFactory` through `registerTransactionalDataSource`. That helper first calls `deleteDataSourceByName('default')`: `@nestjs/typeorm` calls the factory again on every connection retry, and a leftover registration made `addTransactionalDataSource` throw `DataSource with name "default" has already added`, hiding the real connection error.
  - Tests that call a `@Transactional()` method against a real DB must call `initializeTransactionalContext()` first.

## TypeORM and database pitfalls

- The schema changes only through migrations (`synchronize: false`), so an entity mistake can't drop production columns. After changing an entity:
  1. `npm run migration:run` (local DB up to date), then `npm run migration:generate -- <PascalCaseName>` writes the SQL difference to `libs/common/src/migration/`.
  2. Read the SQL. TypeORM turns a rename or type change into DROP + ADD, which loses data: rewrite it as `CHANGE`/`MODIFY`, and add any data backfill.
  3. Add the class to `MIGRATIONS` in `migration/index.ts` and run `npm run migration:run`. It fails while the schema still differs from the entities.
- Never edit a migration that is already on `master`; add a new one. MySQL DDL can't be rolled back, so keep each migration small.
- Production: the deploy runs `node dist/apps/migration/main` before `pm2 reload`, and stops there on failure, so the old code keeps running on the new schema for a moment. Drop a column one deploy after the code stops using it. Elsewhere (`NODE_ENV` ≠ `production`) the apps run pending migrations at boot (`migrationsRun`).
- `autoLoadEntities` only loads entities passed to some `forFeature()`. Every entity on either side of a relation must be registered, or startup fails with `Entity metadata for X#y was not found`.
- Time zone: `DatabaseModule` uses `timezone: '+09:00'` and the MySQL server must run with `time_zone = +09:00` too (`default-time-zone`; RDS parameter group `Asia/Seoul`). `createdAt`/`updatedAt` are MySQL-filled `TIMESTAMP`s; change both settings together or times shift by 9 hours.
- Per-group sequence numbers (max + 1) are assigned in a Writer, not in entity listeners (`@BeforeInsert` has no DI). In a `@Transactional()` service method, first lock the owning parent row by PK (`findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })`), then read the group's last row with `findOne({ order: { sequence: 'DESC' } })` and save `+ 1`. Locking the sequence table's own range query instead deadlocks through InnoDB gap locks (verified: 2 of 5 concurrent saves failed even with 3 retries); a PK lock on the parent serialises same-owner saves without deadlock (verified with 10). See `AccountWriter.lockOwner` then `PurchaseWriter` `append`/`sell`.
- `Oauth → User` is a unidirectional `@ManyToOne`, so there is no cascade from `User`. Save the `User` first, then the `Oauth` with `user` set, in one `@Transactional()` method (`AuthService.findOrCreateOauthUser`).
- Changing the PK of a table that a foreign key uses, or `Token`'s PK/columns, needs hand-written steps in the migration: follow the `entity-pk-migration` skill (`.claude/skills/entity-pk-migration/SKILL.md`).

## External API pitfalls

Details in `docs/api/external-clients.md`. Call each provider only through its client in `libs/common/src/client/`.

- Toss allows one valid token per client; issuing a new one revokes the previous, so `TossClient` caches it instead of requesting one per call.
- Massive Basic serves a day's data only after midnight US Eastern (13:00/14:00 KST); earlier requests get 403, so don't schedule Massive jobs earlier.
- KIS tokens are stored in `ClientToken` and reused across calls and restarts, because KIS issues at most one token per minute (`EGW00133`).
- data.go.kr `endBasDt` is exclusive, so pass `to + 1 day`.
- The api app has no public bulk-import endpoints. They were removed because any Google account could trigger unbounded external API calls; backfills run as batch jobs (`--run=`). Query APIs get fresh data only through `SecurityRefresher`.

## Auth decisions

- Keep `/auth/access` and `/auth/reissue` as separate endpoints; don't merge them or remove `/auth/access`. `/auth/access` is only for right after login (new access token, refresh token unchanged); `/auth/reissue` is for an expired access token (both tokens rotated).
- JWTs are signed only through `TokenProvider`, which passes the access/refresh secret per call (`JwtModule.register({})` has no default secret).
- A Google OAuth `client_secret_*.json` sits untracked at the repo root, and `.env` holds the secrets. Neither is committed.

## Environment

`.env` (not committed) supplies:

- DB: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL` (`true` in production, where the Lightsail managed MySQL has `require_secure_transport=ON`; `db.config.ts` then verifies the server with the `aws-ssl-profiles` RDS CA bundle. Leave it unset for a local MySQL).
- Server: `PORT`, `HOST` (listen address, default `127.0.0.1`; production runs behind Nginx with `PORT=3000`), `NODE_ENV` (`production` disables Swagger and makes the refresh cookie `secure`).
- Google login: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `API_URL` (the API's public origin, e.g. `http://localhost:8080`), `GOOGLE_CALLBACK_URI` (path only, `/auth/google/callback`). `API_URL + GOOGLE_CALLBACK_URI` must be registered in Google Cloud Console.
- JWT: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (must differ), `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` (seconds).
- CORS: `FRONTEND_URL1` / `FRONTEND_URL2`; `FRONTEND_URL1` is also the post-login redirect target.
- External APIs (see `docs/api/external-clients.md`): `TOSS_CLIENT_ID` / `TOSS_CLIENT_SECRET` (the caller's IP must be on Toss's allowed list), `MASSIVE_API_KEY`, `DATA_GO_KR_SERVICE_KEY`, `KIS_CLIENT_ID` / `KIS_CLIENT_SECRET`.
- Web push: `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`. Notifications are off while any is missing (see `docs/api/notifications.md`).

## Code checks

Once, after finishing the work and before reporting it (or on the whole repo when the user asks), run the duplicate code check and the placement check in the `code-check` skill (`.claude/skills/code-check/SKILL.md`). Ask before refactoring or moving existing code.
