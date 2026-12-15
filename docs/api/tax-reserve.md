# Tax reserve (종합소득세 적립 + 월 남는 돈)

개인사업자가 매달 같은 계약금을 받을 때, 5월 종합소득세·11월 중간예납·부가세에 쓸 돈을 얼마씩 적립하고 고정 지출을 빼면 얼마가 남는지(= 투자 가능액) 추정한다. **추정치이며 세무 신고가 아니다.**

Code: `apps/api/src/tax/` (`TaxModule`).

- `tax-tables.ts`: 직종·업종 경비율·연도별 세율과 한도 상수 표.
- `tax-reserve-calculator.ts`: `calculateTaxReserve(year, setting, contracts, expenses, tables?)`, a pure function.
- `tax-reserve-contract.writer.ts`: `TaxReserveContractWriter`, replaces one year's contracts and fills `year` on old contract rows at boot.
- `restapi/`: controller, service and DTOs.

Entities and their enums (`BusinessType`, `ExpenseMode`, `MonthlyExpenseKind`) are in `libs/common/src/tax/`: `TaxReserveSetting` (PK `id` = User id + `year`), `TaxReserveContract` and `MonthlyExpenseItem` (`userId`, `year`).

Settings, contracts and monthly expenses are stored per tax year, because values such as last year's revenue, last year's tax, contributions, donations, contracts and expenses change every year. Each year's screen shows and saves only that year's rows. A year with nothing saved does not borrow another year's values.

Rows saved before per-year storage got `year` 2026 from the column default (`default: 2026`) when `synchronize` added the column. Contracts saved before per-year storage cannot use a column default, because each row belongs to the year of its own `start`. `TaxReserveContract.year` is therefore nullable: `synchronize` adds it as NULL, and `TaxReserveContractWriter.onApplicationBootstrap` sets `year` = the year of `start` on every row where it is still null (repository `find` + `update` per year, so it is a no-op once filled). A contract that crosses a year (e.g. `2025-10`~`2026-03`) belongs to its start year and is clipped to that year in the calculation; saving that year again needs its `end` moved into the year. Only rows from before this change can be null; new rows always get `year`.

The old FK `id → user.id` used `PRIMARY(id)` as its index, so `DROP PRIMARY KEY` would have failed; the relation therefore has an explicit `foreignKeyConstraintName` (`FK_tax_reserve_setting_user`). With a new name, `synchronize` drops the old FK first, changes the PK to (`id`, `year`), then creates the FK again, all in one boot.

## `GET /tax-reserve?year=YYYY`

JWT. `year` is optional; it defaults to this year in Asia/Seoul. The response is `TaxReserveResponse`:

- `year`: the year asked for.
- `occupations`: `{ code, label }[]`, read from the `OCCUPATIONS` table.
- `setting`: `TaxReserveSettingDto | null`, the setting saved for `year`. Null when nothing was saved for that year.
- `contracts`: `ContractDto[]` (`{ start, end, monthlyAmount, employmentInsurance, industrialAccidentInsurance }`), the contracts saved for `year`, in `start` order. Empty when nothing was saved for that year.
- `expenses`: `ExpenseItemDto[]`, the expense items saved for `year`, in `sortOrder` order. Empty when nothing was saved for that year.
- `result`: `TaxReserveResultDto | null`. It is null when there is no setting, or when no contract overlaps `year`. It uses only `year`'s setting, contracts and expenses.
- `previousYearEstimatedTax`: `string | null`, the `determinedTax` of the result computed from the setting, contracts and expenses saved for `year − 1`. Null when there is no setting for `year − 1` or its result is null. It is not used in the calculation: the frontend offers it as a button that copies it into the `previousYearTax` field, and the user then saves. `determinedTax` does not depend on `previousYearTax` (that only feeds `interimPrepayment`), so the previous year needs no further lookback.
- `previousYearContractRevenue`: `string | null`, the revenue of `year − 1` from the contracts saved for `year − 1`: the same definition as `result.revenue` (step 1 of the calculation, `contractRevenueOf`), whole won. It is the `revenue` of that year's result when there is one; when `year − 1` has contracts but no setting (possible for contracts saved before per-year storage: they got `year` from their own `start`, while old settings all became 2026), it is computed from the contracts alone. Null when `year − 1` has no saved contract, or none overlaps `year − 1`. It is not used in the calculation: the frontend offers it as a button that copies it into the `previousYearRevenue` field, and the user then saves. The expense-method choice uses only the entered `previousYearRevenue`.
- `financialIncome`: `FinancialIncomeDto`.

Amounts are decimal strings in whole won, truncated; only each period's `monthlyReserve` is rounded up. Rates are decimal strings (`'0.752'` = 75.2%). Field meanings are in the Swagger descriptions (`restapi/dto/tax-reserve.dto.ts`).

## `PUT /tax-reserve`

JWT. The body has `year` (required integer, 1900–2999, the same range as the GET query), every setting field for that year, plus that year's `contracts: { start, end, monthlyAmount, employmentInsurance, industrialAccidentInsurance }[]` and `expenses: { name, kind, monthlyAmount }[]` (`restapi/dto/tax-reserve.schema.ts`).

- Contracts let one year hold several monthly amounts (e.g. 3.7M for 2026-01~06, then 4.5M from 2026-07). `end` null = no end date yet, i.e. through December of `year`.
- 특수고용(노무제공자) insurance: the contractor deducts the worker's share of 고용보험 and 산재보험 before paying. The setting `laborInsurance` (boolean, per year) turns it on, and each contract carries the monthly amounts from its 지급명세서: `employmentInsurance` and `industrialAccidentInsurance` (whole won per month, `TaxReserveContract` decimal columns with default 0). The amounts are stored even while `laborInsurance` is false and are then ignored by the calculation. Rows saved before these columns existed got 0 from `synchronize` (column add only, no PK or FK change).
- One `@Transactional()` method saves the setting for (`user`, `year`), deletes that year's contracts and expense items (other years' rows stay), and inserts both lists again with `year` and `sortOrder` = array index.
- It returns the same response as GET for the body's `year`.
- Validation:
  - Amounts are integer strings of 0 or more (`/^\d{1,15}$/`), including a contract's `employmentInsurance` and `industrialAccidentInsurance` (errors on `['contracts', i, '<field>']`, message `'0 이상 정수 문자열이어야 합니다. (예: "7000000")'`).
  - `contracts` holds 1 to 20 items. Months are `YYYY-MM`; `end ≥ start`, otherwise the error is on `['contracts', i, 'end']`.
  - Each contract's `start` and `end` (when not null) must be a month of the body `year` (`YYYY` = `year`). Otherwise the error is on `['contracts', i, 'start']` or `['contracts', i, 'end']` with the message `'<year>년 안의 월이어야 합니다.'` (e.g. `'2025년 안의 월이어야 합니다.'`). This check is on the whole body, so its issues come with the field issues.
  - Contracts may not overlap by even one month (`end` null = open-ended). The later contract in array order gets the error on `['contracts', i, 'start']`.
  - `startupReductionRate` is one of 0, 50, 75 or 100; `dependents` is at least 1.
  - `occupation` is a key of `OCCUPATIONS`.
- Fields with a default may be left out:
  - A contract's `end`, `previousYearRevenue`, `startupReductionStartYear` and `previousYearTax` default to null.
  - Amounts default to `'0'`, `dependents` to 1 and `startupReductionRate` to 0.
  - A contract's `employmentInsurance` and `industrialAccidentInsurance` default to `'0'`.
  - `doubleEntryBookkeeping`, `excludeNoBookkeepingPenalty` and `laborInsurance` default to false, and `electronicFiling` to true. `hometownDonation` defaults to `'0'`.
  - `expenses` defaults to `[]`.

`occupation` is stored as `varchar` instead of a DB enum. A new occupation is then just one more line in `OCCUPATIONS` (and its industry code in `INDUSTRY_RATES`), with no schema change.

## Calculation (`calculateTaxReserve`)

Each step truncates to whole won, and later steps use the truncated values, so the figures shown on screen add up.

1. **Revenue.** Each contract is clipped to `year` (`end` null = to December). Contracts that do not overlap are dropped; the rest are the `periods`, in `start` order. With no periods the result is null. `months` = Σ period months and `revenue = Σ(monthlyAmount × period months)`.
2. **Expenses.** `expensesByKind` holds the monthly sum for each of the six kinds, in enum order, 0 included. `pensionYear` = NATIONAL_PENSION × 12 and `healthYear` = HEALTH_INSURANCE × 12.
   - 고용·산재보험 (`laborInsurance`): each period's `monthlyLaborInsurance` = its contract's `employmentInsurance + industrialAccidentInsurance`, and `laborInsuranceYear = Σ(monthlyLaborInsurance × period months)`. Both are 0 when `laborInsurance` is false, and then the whole result is the same as without these fields. `contractRevenueOf` carries the amount on each clipped period, so a contract clipped to the year counts only its months in the year; revenue does not change.
3. **Income amount** (`incomeAmount`, at least 0). `industryCode = OCCUPATIONS[occupation].industryCode[businessType]`.
   - BOOK: `revenue − bookExpenses − healthYear − laborInsuranceYear`.
   - RATE: the expense method comes from `expenseMethodReason`:
     - New business (`businessStartYear == year`): SIMPLE when `revenue < bookkeepingThreshold` (NEW_BUSINESS), else STANDARD (CURRENT_REVENUE_ABOVE).
     - `previousYearRevenue` null: STANDARD (PREV_REVENUE_MISSING). `previousYearContractRevenue` is not substituted.
     - `previousYearRevenue < simpleThreshold`: SIMPLE when `revenue < bookkeepingThreshold` (PREV_REVENUE_BELOW), else STANDARD (CURRENT_REVENUE_ABOVE).
     - Otherwise STANDARD (PREV_REVENUE_ABOVE).
     - CURRENT_REVENUE_ABOVE: since the 2018 amendment of 소득세법 시행령 §143④, an ongoing business also loses the simple rate when the current year's revenue is at or above the 복식부기 threshold.
   - SIMPLE: expenses = `revenue × simpleRate`. Industries with an excess rate (`excessRate`, 940***) apply `min(revenue, 40M) × simpleRate + max(0, revenue − 40M) × excessRate`. `incomeAmount = revenue − expenses`.
   - STANDARD: `incomeAmount = min(revenue × (1 − standardRate), revenue × (1 − simpleRate) × multiplier)`. It assumes 주요경비 of 0. `multiplier` is 2.8, or 3.4 for a 복식부기의무자 (`previousYearRevenue ≥ bookkeepingThreshold`).
   - RATE (SIMPLE and STANDARD) ignores `laborInsuranceYear`: the tax is the same with the option on or off.
4. **Deductions.** `1,500,000 × dependents + pensionYear + min(yellowUmbrella, limit) + otherDeductions`. The 노란우산 limit depends on the business income amount. `taxBase = max(0, incomeAmount − deductions)`.
5. **Calculated tax.** Progressive rates since 2023:
   - ≤ 14M: 6%.
   - ≤ 50M: 15% − 1.26M.
   - ≤ 88M: 24% − 5.76M.
   - ≤ 150M: 35% − 15.44M.
   - ≤ 300M: 38% − 19.94M.
   - ≤ 500M: 40% − 25.94M.
   - ≤ 1B: 42% − 35.94M.
   - above: 45% − 65.94M.
6. **청년창업 reduction.** `startupReductionStartYear ≤ year ≤ start + 4`: `calculatedTax × rate%`. Whether the age, region and industry requirements are met is up to the user; the code does not check them.
7. **Tax credits**, capped at the tax after the reduction (`appliedTaxCredits`):
   - 연금계좌: `min(min(pensionSavings, 6M) + irpContribution, 9M)` × 15% when incomeAmount ≤ 45M, else 12%.
   - 기장세액공제: only when BOOK and `doubleEntryBookkeeping`: `min(calculatedTax × 20%, 1M)`.
   - 표준세액공제 70,000.
   - 전자신고 20,000 when `electronicFiling` is on.
   - 고향사랑기부금 (`hometownDonationCredit`): `min(donation, 100,000) × 100/110`, truncated, plus each tier rate × the donated amount above 100,000 that falls in that tier, up to the yearly donation cap. For 2023–2025 that is 15% on everything above 100,000; 2026 onwards is 40% for 100,000–200,000 and 15% above. The cap is 5M through 2024 and 20M from 2025. Because local income tax is 10% of `determinedTax`, a 100,000 donation lowers the two together by about 100,000 (90,909 + 9,091).
   - General donations (기부금) are not included: a filer with only business income who files on an estimate (경비율) gets no donation credit.
   - `otherTaxCredits`.
8. **무기장가산세** (`noBookkeepingPenalty`): RATE and not a small business gives `calculatedTax × 20%`. A small business started this year, or had `previousYearRevenue < 48M`. `excludeNoBookkeepingPenalty: true` forces it to 0. This is a switch for a user who judges that no penalty applies, for example because they are a small business in a way the estimate cannot see.
9. **Tax.** `determinedTax = max(0, calculatedTax − reduction − credits) + penalty`, and `localTax = determinedTax × 10%`.
10. **Already paid.**
    - FREELANCER: `withheldTax = revenue × 3%` and `withheldLocalTax = revenue × 0.3%`. VAT_INVOICE: 0.
    - `interimPrepayment = previousYearTax / 2`, or 0 when not given. Only the entered `previousYearTax` is used; `previousYearEstimatedTax` is not substituted. It is also 0 when the half is under 500,000 won: 소득세법 §86 4호 does not collect a 중간예납 that small (소액부징수), so the amount is paid with the May return instead.
11. **May payment.** `mayPayment = determinedTax − withheldTax − interimPrepayment` and `mayLocalPayment = localTax − withheldLocalTax`. A negative value is an expected refund and is returned as is.
12. **Reserve.** `reserveTotal = max(0, mayPayment + mayLocalPayment) + interimPrepayment`, and `reserveRate = reserveTotal / revenue` (6 decimals, truncated; 0 when revenue is 0).
13. **Monthly cash flow, per period** (`periods[]`: `start`, `end`, `months`, `monthlyAmount` and the fields below). The reserve is split by revenue share, so a month with a bigger contract sets aside more.
    - `monthlyReserve = ceil(monthlyAmount × reserveTotal / revenue)`, computed from the exact ratio rather than the truncated `reserveRate`.
    - `monthlyDeposit` = FREELANCER `monthlyAmount × 0.967`, VAT_INVOICE `× 1.1`, minus `monthlyLaborInsurance` (what the contractor actually pays in).
    - `monthlyVat` = VAT_INVOICE `monthlyAmount × 10%`, else 0.
    - `monthlyRemaining = monthlyDeposit − monthlyReserve − monthlyVat − monthlyExpenses`. It may be negative. `monthlyExpenses` and `expensesByKind` stay at the top level of `result`.

## Financial income (`financialIncome`)

A warning for 금융소득 종합과세 (2,000만 원 threshold). It does not compute the combined tax.

- `krwAmount` is the pre-tax `krwAmount` of the year's taxed dividends, paid or scheduled.
- For each NORMAL account (`isTaxedAccount`), the service calls `DividendHistoryCalculator.calculate(user, { from: 'YYYY-01-01', to: 'YYYY-12-31', accountId }, undefined, false)`.
  - It sums `months` items plus `scheduled` items, leaving out `taxFree` ones.
  - It goes account by account because an item with both NORMAL and ISA/IRP holdings would otherwise count its tax-free part as well.
  - `refresh = false` skips `SecurityRefresher`, so only stored dividends and exchange rates are used.
- `missingExchangeRate` is true when a taxed USD item has no `krwAmount`; that item is left out of the sum.
- `exceeds` is `krwAmount > 20,000,000`.
- The app has no interest income, so interest is not included.

## Constants and sources (`tax-tables.ts`)

| Value | Source / status |
|---|---|
| 722000: simple 75.2%, standard 24.7%, no excess rate | 국세청 고시 제2026-14호 (2025년 귀속 경비율), https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2205&bbsId=1120&nttSn=1350024 — confirmed |
| 940909: simple 64.1%, excess 49.7%, standard 17.4% | Same notice — confirmed. It says that for 인적용역 (940***), revenue up to 40M uses the base rate and the part above uses the excess rate |
| Simple-rate threshold 36M (722000 정보통신업, 940909 인적용역) | 소득세법 시행령 §143④ — 확인 필요 (blog summaries only; 940909 uses 36M as 인적용역) |
| 복식부기 threshold 150M (722000) / 75M (940909) | 소득세법 시행령 §208⑤ — 확인 필요 |
| STANDARD multiplier 2.8 / 3.4 | 소득세법 시행령 §143③ — 확인 필요 (not found in a search) |
| 무기장가산세 = calculated tax × 20%, small business threshold 48M | 소득세법 §81의5, 시행령 §147의2 — the 20% is confirmed; the 48M is 확인 필요. `revenue × 0.07%` is the 복식부기의무자 무신고가산세 floor, not the 무기장가산세, so it is not used. When a 복식부기의무자 files on an estimate it counts as not filing, and a larger penalty may apply; that is not computed |
| 노란우산 limit (2025~): ≤40M 6M / ≤100M 4M / above 2M (2023–2024: 5M / 3M / 2M) | 조세특례제한법 §86의3 — 확인 필요: some sources give four tiers (≤40M 6M, ≤60M 5M, ≤100M 4M, above 2M) |
| 중간예납 소액부징수: not collected under 500,000 won (`interimPrepaymentMinimum`) | 소득세법 §86 4호 — confirmed in summaries of the article. The 1,000-won truncation of the 중간예납 amount is not modelled |
| 고향사랑기부금: cap 5M → 20M from 2025; up to 100,000 credited 100/110; above it 15%; 2026~ 100,000–200,000 at 40% | 조세특례제한법 §58. The MOIS page (https://mois.go.kr/frt/sub/a06/b06/hometownLovedonation/screen.do) confirms the 20M cap from 2025-01-01, "full credit up to 100,000", 44% for 100,000–200,000 and 16.5% above 200,000. Those rates include local income tax, so national tax is 40% / 15%. That the 40% tier starts with 2026 donations comes from news on the 2025 tax reform — 확인 필요. Disaster-area local governments (33%) are not modelled |
| 노무제공자 본인 부담 고용·산재보험료의 사업소득 필요경비 산입 (BOOK에서 `laborInsuranceYear`를 경비로) | 근거 조문 미확인 (소득세법 §27 필요경비 계산 일반 원칙으로 추정) — 확인 필요. RATE does not add it, because the expense rate already stands for all expenses |
| Progressive rates (2023~), 연금계좌 credit (6M / 9M, 15% / 12%, 45M), 기장세액공제 20% capped at 1M, 표준세액공제 70,000, 전자신고 20,000, 청년창업 reduction 5 years | 소득세법, 조세특례제한법 — general rules, not checked against a notice |

- Years: a year-keyed table uses the latest year ≤ `year`, falling back to the oldest year. `INDUSTRY_RATES` only has 2025, so other years use 2025 rates as well.
- Not modelled:
  - 최저한세.
  - 주요경비 (STANDARD).
  - 성실신고확인 thresholds.
  - Health insurance outside BOOK.
