---
name: code-check
description: Duplicate code check and placement check for the income backend. Run once after finishing a change and before reporting it, or when the user asks for a whole-repo check.
---

# Code check (income)

Run both checks once, after finishing the work and before reporting it, on the touched files and their neighbours. Run them on the whole repo when the user asks. Report in Korean. Ask before refactoring or moving existing code, because shared helpers and moves change several call sites at once.

## Duplicate code check

Look for duplicated source: the same or nearly the same function/expression in two or more places (e.g. a private helper re-implementing one in `libs/common/src/base/`, the same inline calculation repeated). Report in two groups:

- **확장 가능성 있음 (공통화 대상):** generic logic used, or likely to be used, in several places (date/money/decimal math, parsing of external API values, sorted-list lookups, chunking/retry). Name each copy (`file:line`), the shared helper it should become and where it goes (`libs/common/src/base/` or the domain folder of `libs/common`, following the Shared helpers and barrel rules in `CLAUDE.md`), and whether existing tests cover it.
- **확장 가능성 없음 (유지):** code that only looks alike: a domain rule specific to one market/endpoint (e.g. `priceLookupDate`, `krwTradingDayBefore`, `tossTradeDate`), a one-off used in a single place, or similar shapes with different meaning. Say briefly why each stays.

If nothing is duplicated, say so in one line.

## Placement check

Check that each function, method or constant you added or moved fits where it goes: the file/class name and role should describe it.

- File/class role: a helper file holds only what its name says (`base/iso-date.ts` = 'YYYY-MM-DD' string math, not market rules like `krwPriceDate`; `base/date-range.ts` = from/to ranges; `balance/dividend-tax.ts` = tax decisions; `client/<name>/` = that provider's formats). Implementation-layer classes follow their role; a generic private helper in a service/calculator belongs in a helper file.
- Owner domain: code acting on an entity goes to that entity's domain folder; a check/lock on a `User`/`Account` belongs to `user/` (e.g. `AccountWriter.lockOwner`).
- Shared or app-only: `libs/common` only when the batch also uses it or it is generic (e.g. `priceLookupDate` stays in `apps/api/src/security/price-date.ts`).
- Dependency direction: the natural home must not create a cycle. If it would, keep it where it is and say why (e.g. `AccountReader.hasPurchases` reads `PurchaseDateBalance` but stays in `user/` because `UserModule` can't import `BalanceModule`).

Put new code in the natural place from the start and mention it in one line of the report. For existing code in the wrong place, report in two groups: **옮기는 게 자연스러움** (`file:line`, where it should go and why) and **지금 위치가 자연스러움 (유지)** (briefly why). If everything fits, say so in one line.
