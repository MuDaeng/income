# Accounts (계좌)

## Entity

`Account` (`libs/common/src/user/account.entity.ts`, table `account`) is the account a purchase belongs to.

- Composite PK `userId` + `id` (= per-user sequence).
- `securityCompany`: `SecurityCompany` enum (`libs/common/src/user/security-company.enum.ts`, Korean brokers + `ETC`).
- `accountType`: `AccountType` enum `NORMAL`·`ISA`·`IRP`·`PS`.

Relations: `PurchaseDateBalance → UserBalance → Account → User`.

- `UserBalance` (PK `userId` + `accountId` + `securityId`) and `PurchaseDateBalance` (PK `userId` + `accountId` + `securityId` + `purchaseDate` + `sequence`) both carry `accountId`. `PurchaseDateBalance` has no broker column any more.
- `sequence` is still numbered per (user, security, purchaseDate) across accounts (`PurchaseWriter.saveWithNextSequence`), so `securityId` + `purchaseDate` + `sequence` still identifies one row and the sell/delete/patch APIs keep that key.

## Module

The feature lives in `apps/api/src/user/` (`UserModule`, exports `AccountReader`/`AccountWriter`, imported by `BalanceModule`).

- `AccountWriter`: `lockOwner`, `create`, `resolve`, `updateType`, `remove`.
- `AccountWriter.lockOwner` locks the one `User` row (401 when the user is missing). It is shared by `AccountService` and `BalanceService`.
- `AccountReader.hasPurchases` reads `PurchaseDateBalance`, which is why `UserModule` registers that entity. It stays in `user/` because `UserModule` can't import `BalanceModule`.

## API (all JWT)

### `GET /accounts?securityCompany`

`AccountService.getAccounts` → `{ accounts: [{ id, securityCompany, accountType }] }`, id order. Omitted `securityCompany` = all accounts.

### `POST /accounts`

201, `AccountService.createAccount`, body `{ securityCompany, accountType? }` (omitted type = `NORMAL`) → `{ id, securityCompany, accountType }`.

`@Transactional()`: `AccountWriter.lockOwner` locks the `User` row, then `AccountWriter.create` saves id = the user's max + 1.

### `PATCH /accounts/:id/type`

Body `{ accountType }`. Not the user's account → 404.

### `DELETE /accounts/:id`

204, `AccountService.deleteAccount`.

- Not the user's → 404.
- Any `PurchaseDateBalance` row of that account, sold ones included (`AccountReader.hasPurchases`) → 400. The FKs cascade, so deleting would wipe the history. Move rows with `PATCH /balance/purchases/account` or delete them first.

## Account resolution for writes

Writes also create accounts on their own. `AccountWriter.resolve(userId, securityCompany, accountId?)` picks the account for writes:

1. The given `accountId` (not the user's → 404, other broker → 400).
2. Else the user's first account of that broker (id order).
3. Else it creates a `NORMAL` account (`create`, id = the user's max + 1). Call it after `AccountWriter.lockOwner`.

Used by `POST /balance` (see `purchases.md`) and the broker imports (see `broker-import.md`).

## Account filter on queries

The query filters take an optional `accountId` (query string, coerced to a positive int; `optionalAccountIdQuery`): `GET /balance`, `/balance/purchases`, `/balance/monthly`, `/balance/dividends`, `/balance/returns`, `/balance/dividend-metrics`, `/balance/dividend-forecast`. It is passed on to `DividendHistoryCalculator.calculate` / `PurchaseReader.findByUser`. Omitted = all accounts.

## Account amounts

`GET /balance` reads `UserBalance` per account, so it keeps one row per security (`uniqueBySecurity`). Each `GET /balance` item and the `GET /balance/purchases` response carry `accountAmounts` (see `purchases.md`).
