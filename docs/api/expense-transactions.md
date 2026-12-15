# Expense transactions (지출 내역)

The user uploads the Banksalad "데이터 내보내기" spreadsheet (one year of household accounts). The frontend parses it in the browser, keeps only rows of type 지출 (transfers and income are left out), classifies each row into a `MonthlyExpenseKind`, and sends the rows here. The server only stores, lists and summarises them. The summary also fills the tax reserve's monthly expense items with yearly monthly averages.

Code: `apps/api/src/expense/` (`ExpenseModule`).

- `expense-summary.ts`: `summarizeMonths` and `fillItems`, pure functions.
- `restapi/`: controller, service and DTOs.

Entity `ExpenseTransaction` (`libs/common/src/expense/`, PK `(userId, occurredAt, sequence)`, `User` FK `ON DELETE CASCADE`):

- `occurredAt`: `DATETIME`, the KST wall-clock time. The API takes and returns `'YYYY-MM-DDTHH:mm:ss'` with no offset. `parseKstDateTime`/`formatKstDateTime` (`libs/common/src/base/kst-date-time.ts`) convert with an explicit `+09:00`, so the Node server's time zone does not matter; mysql2 then writes it with the `+09:00` connection time zone.
- `sequence`: 1-based position among the user's transactions with the same `occurredAt`.
- `category` (varchar 50), `subcategory` (varchar 50, null = none), `content` (varchar 200), `paymentMethod` (varchar 100).
- `amount`: `decimalColumn`, whole won. Spending is positive, refunds are negative.
- `kind`: `MonthlyExpenseKind` (shared with the tax reserve). `source`: `ExpenseSource` (`BANKSALAD` for now).

Banksalad rows have no transaction ID, so uploads replace a whole period instead of matching rows.

## `POST /expense-transactions/import`

JWT, 200. Body (`restapi/dto/expense-transaction.schema.ts`):

```
{ from: 'YYYY-MM-DD', to: 'YYYY-MM-DD',
  transactions: [{ occurredAt: 'YYYY-MM-DDTHH:mm:ss', category, subcategory, content, amount, paymentMethod, kind }] }
```

- `from` and `to` are required here (unlike the date-range query policy): they are the period being replaced. `from ≤ to`, otherwise the error is on `['from']`.
- 0 to 3,000 transactions (`MAX_IMPORT_TRANSACTIONS`). Each `occurredAt` date must fall within `from`~`to`; otherwise the error is on `['transactions', i, 'occurredAt']`.
- `occurredAt` is exactly `YYYY-MM-DDTHH:mm:ss` (a real date, no `Z`, offset or fractional seconds).
- `amount` is a non-zero integer string, at most 14 digits (the integer part of `DECIMAL(20, 6)`), negative allowed (`/^-?[1-9]\d{0,13}$/`).
- `category` 1–50 characters; `subcategory` up to 50 or null (empty becomes null); `content` up to 200; `paymentMethod` up to 100. Strings are trimmed.
- `kind` is a `MonthlyExpenseKind`.

One `@Transactional()` method deletes the user's transactions from `from` 00:00:00 to `to` 23:59:59 KST and inserts the new ones, 1,000 rows per `insert` (`insertInChunks`). `sequence` is numbered from 1 within each `occurredAt`, in request array order, over the whole list before it is chunked; the period was just emptied, so there is no existing maximum to read and no row to lock. Uploading the same file again, or a file whose period overlaps, leaves no duplicates; transactions outside the period stay.

Response `{ deletedCount, insertedCount }` (numbers).

The cap keeps a request under the 1 MB JSON body limit (`main.ts`, and Nginx `client_max_body_size` in `deploy/nginx/`): 3,000 rows are about 0.6 MB. A year of Banksalad spending is about 2,000 rows.

## `GET /expense-transactions?year=YYYY&month=M&kind=KIND`

JWT. `year` is required (1900–2999); `month` (1–12, `03` accepted) and `kind` are optional. Returns `ExpenseTransactionDto[]`, newest first (`occurredAt` DESC, then `sequence` DESC):

`{ occurredAt: 'YYYY-MM-DDTHH:mm:ss', sequence, category, subcategory: string | null, content, amount: string, paymentMethod, kind }`

`amount` is a whole-won integer string (`'-3000'` for a refund). `occurredAt` + `sequence` identify a transaction in PATCH and DELETE. A new import of the period numbers them again, so reload the list after an import.

## `PATCH /expense-transactions`

JWT. Body `{ occurredAt, sequence, kind }`: the key as the list returned it (`occurredAt` has the same format check as the import, `sequence` is a positive integer number) and the new kind. Changes the kind of one of the user's own transactions and returns it as `ExpenseTransactionDto`. A key the user has no transaction for is 404 (`'지출 거래를 찾을 수 없습니다.'`).

## `DELETE /expense-transactions?occurredAt=YYYY-MM-DDTHH:mm:ss&sequence=N`

JWT, 204 with no body. Deletes one of the user's own transactions, for rows that are not spending (e.g. a deposit Banksalad lists as 지출). Both query values are required and checked like PATCH (`sequence` is converted from the query string), otherwise 400. A key the user has no transaction for is 404 (`'지출 거래를 찾을 수 없습니다.'`); the service deletes by the PK and checks `affected`. The other transactions keep their `sequence`, so a gap can remain.

The deletion is not remembered: importing the same period again replaces it with the file's contents, so a deleted transaction comes back.

## `GET /expense-transactions/summary?year=YYYY`

JWT. Returns `ExpenseSummaryResponse`:

- `year`.
- `months`: `{ month: 'YYYY-MM', total, byKind }[]` for months that have transactions, in month order. `total` is the month's sum (refunds subtract). `byKind` holds all six kinds in enum order, `'0'` when a kind has none.
- `monthCount`: the number of entries in `months` (months of that year with transactions).
- `fillItems`: `{ name, kind, monthlyAmount }[]` for the tax reserve's "거래내역으로 채우기":
  - `NATIONAL_PENSION` and `HEALTH_INSURANCE` are one line each named "국민연금" and "건강보험" (Banksalad's subcategory is "보험" for both, so it cannot tell them apart).
  - `UTILITY` and `FIXED` are one line per subcategory; a missing subcategory or "미분류" uses the category instead.
  - `LIVING` is one line named "생활비". `OTHER` is left out.
  - `monthlyAmount` = the year's sum for the line ÷ `monthCount`, truncated to whole won. Lines of 0 or less are dropped.
  - Order: NATIONAL_PENSION, HEALTH_INSURANCE, UTILITY, FIXED, LIVING, then amount descending (name on ties).
  - Names are cut to 50 characters (`EXPENSE_ITEM_NAME_MAX_LENGTH`, the `PUT /tax-reserve` expense name limit).

With no transactions in the year: `monthCount: 0`, `months: []`, `fillItems: []`. Amounts are whole-won integer strings.
