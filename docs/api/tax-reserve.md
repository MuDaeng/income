# Tax reserve (종합소득세 적립 + 월 남는 돈)

개인사업자가 매달 같은 계약금을 받을 때, 5월 종합소득세·11월 중간예납·부가세에 쓸 돈을 얼마씩 적립하고 고정 지출을 빼면 얼마가 남는지(= 투자 가능액) 추정한다. **추정치이며 세무 신고가 아니다.**

Code: `apps/api/src/tax/` (`TaxModule`).

- `tax-tables.ts`: 직종·업종 경비율·연도별 세율과 한도 상수 표.
- `tax-reserve-calculator.ts`: `calculateTaxReserve(year, setting, contracts, expenses, tables?)`, a pure function.
- `financial-income.calculator.ts`: `FinancialIncomeCalculator`, the year's taxed dividends received and expected.
- `financial-income-tax.ts`: `calculateFinancialIncomeTax(...)`, a pure function for the extra tax above 2,000만 원.
- `health-insurance-increase.ts`: `calculateHealthInsuranceIncrease(...)`, a pure function for the yearly health insurance added by financial income.
- `tax-reserve-contract.writer.ts`: `TaxReserveContractWriter`, replaces one year's contracts.
- `restapi/`: controller, service and DTOs.

Entities and their enums (`BusinessType`, `ExpenseMode`, `HealthInsuranceType`, `MonthlyExpenseKind`) are in `libs/common/src/tax/`: `TaxReserveSetting` (PK `id` = User id + `year`), `TaxReserveContract` (PK `userId`, `year`, `start`; contracts of one year cannot overlap, so `start` is unique in the year) and `MonthlyExpenseItem` (PK `userId`, `year`, `sequence`; `sequence` is the 1-based position in the year's list).

Settings, contracts and monthly expenses are stored per tax year, because values such as last year's revenue, last year's tax, contributions, donations, contracts and expenses change every year. Each year's screen shows and saves only that year's rows. A year with nothing saved does not borrow another year's values.


The old FK `id → user.id` used `PRIMARY(id)` as its index, so `DROP PRIMARY KEY` would have failed; the relation therefore has an explicit `foreignKeyConstraintName` (`FK_tax_reserve_setting_user`). It was changed this way while the schema was still managed by `synchronize`.

## `GET /tax-reserve?year=YYYY`

JWT. `year` is optional; it defaults to this year in Asia/Seoul. The response is `TaxReserveResponse`:

- `year`: the year asked for.
- `occupations`: `{ code, label }[]`, read from the `OCCUPATIONS` table.
- `setting`: `TaxReserveSettingDto | null`, the setting saved for `year`. Null when nothing was saved for that year.
- `contracts`: `ContractDto[]` (`{ start, end, monthlyAmount, employmentInsurance, industrialAccidentInsurance }`), the contracts saved for `year`, in `start` order. Empty when nothing was saved for that year.
- `expenses`: `ExpenseItemDto[]`, the expense items saved for `year`, in the order they were sent. `sortOrder` is the 0-based position (`sequence − 1`). Empty when nothing was saved for that year.
- `result`: `TaxReserveResultDto | null`. It is null when there is no setting, or when no contract overlaps `year`. It uses only `year`'s setting, contracts and expenses.
- `previousYearEstimatedTax`: `string | null`, the `determinedTax` of the result computed from the setting, contracts and expenses saved for `year − 1`. Null when there is no setting for `year − 1` or its result is null. It is not used in the calculation: the frontend offers it as a button that copies it into the `previousYearTax` field, and the user then saves. `determinedTax` does not depend on `previousYearTax` (that only feeds `interimPrepayment`), so the previous year needs no further lookback.
- `previousYearContractRevenue`: `string | null`, the revenue of `year − 1` from the contracts saved for `year − 1`: the same definition as `result.revenue` (step 1 of the calculation, `contractRevenueOf`), whole won. It is the `revenue` of that year's result when there is one; if `year − 1` has contracts but no setting (PUT always saves both), it is computed from the contracts alone. Null when `year − 1` has no saved contract, or none overlaps `year − 1`. It is not used in the calculation: the frontend offers it as a button that copies it into the `previousYearRevenue` field, and the user then saves. The expense-method choice uses only the entered `previousYearRevenue`.
- `financialIncome`: `FinancialIncomeDto`.
- `financialIncomeForecast`: `FinancialIncomeForecastDto`, always present. See "Financial income forecast" below.

Amounts are decimal strings in whole won, truncated; only each period's `monthlyReserve` is rounded up. Rates are decimal strings (`'0.752'` = 75.2%). Field meanings are in the Swagger descriptions (`restapi/dto/tax-reserve.dto.ts`).

## `PUT /tax-reserve`

JWT. The body has `year` (required integer, 1900–2999, the same range as the GET query), every setting field for that year, plus that year's `contracts: { start, end, monthlyAmount, employmentInsurance, industrialAccidentInsurance }[]` and `expenses: { name, kind, monthlyAmount }[]` (`restapi/dto/tax-reserve.schema.ts`).

- Contracts let one year hold several monthly amounts (e.g. 3.7M for 2026-01~06, then 4.5M from 2026-07). `end` null = no end date yet, i.e. through December of `year`.
- 특수고용(노무제공자) insurance: the contractor deducts the worker's share of 고용보험 and 산재보험 before paying. The setting `laborInsurance` (boolean, per year) turns it on, and each contract carries the monthly amounts from its 지급명세서: `employmentInsurance` and `industrialAccidentInsurance` (whole won per month, `TaxReserveContract` decimal columns with default 0). The amounts are stored even while `laborInsurance` is false and are then ignored by the calculation. Rows saved before these columns existed got 0 from `synchronize` (column add only, no PK or FK change).
- `otherFinancialIncome` (setting field, optional): interest and dividends the app does not know, yearly total before tax. When it is left out the stored value stays (0 for a new row), so clients that do not send it yet never erase it.
- `healthInsuranceType` (setting field, optional): `REGIONAL`, `EMPLOYEE` or null (not chosen, the default of a new row). When it is left out the stored value stays, like `otherFinancialIncome`; null clears it. Every other omitted field is reset to its default.
- `paidNextMonth` (setting field, optional boolean): the user is paid the month after the work. When it is left out the stored value stays (false for a new row).
- One `@Transactional()` method saves the setting for (`user`, `year`), deletes that year's contracts and expense items (other years' rows stay), and inserts both lists again with `year`; expense items get `sequence` = array index + 1.
- It returns the same response as GET for the body's `year`.
- Validation:
  - Amounts are integer strings of 0 or more, at most 14 digits, the integer part of `DECIMAL(20, 6)` (`/^\d{1,14}$/`), including a contract's `employmentInsurance` and `industrialAccidentInsurance` (errors on `['contracts', i, '<field>']`, message `'0 이상 정수 문자열이어야 합니다. (예: "7000000")'`).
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

`taxRuleYear` and `expenseRateYear` in the result say which row of `INCOME_TAX_RULES` and `INDUSTRY_RATES` was used (see Constants below). When one is smaller than `year`, that year has no confirmed row yet and an earlier one was used. Years before the oldest row get the oldest one, so there the number is larger than `year`.

Each step truncates to whole won, and later steps use the truncated values, so the figures shown on screen add up.

1. **Revenue.** Each contract is clipped to `year` (`end` null = to December). Contracts that do not overlap are dropped; the rest are the `periods`, in `start` order. With no periods the result is null. `months` = Σ period months and `revenue = Σ(monthlyAmount × period months)`.
2. **Expenses.** `expensesByKind` holds the monthly sum for each of the six kinds, in enum order, 0 included. `pensionYear` = NATIONAL_PENSION × 12 and `healthYear` = HEALTH_INSURANCE × 12.
   - 고용·산재보험 (`laborInsurance`): each period's `monthlyLaborInsurance` = its contract's `employmentInsurance + industrialAccidentInsurance`, and `laborInsuranceYear = Σ(monthlyLaborInsurance × period months)`. Both are 0 when `laborInsurance` is false, and then the whole result is the same as without these fields. `contractRevenueOf` carries the amount on each clipped period, so a contract clipped to the year counts only its months in the year; revenue does not change.
3. **Income amount** (`incomeAmount`, at least 0). `industryCode = OCCUPATIONS[occupation].industryCode[businessType]`.
   - BOOK: `revenue − bookExpenses − healthYear − laborInsuranceYear − hometownDonationExpense`.
     - `hometownDonationExpense` = the donation above 100,000, up to the yearly cap and never more than the income left before it (조세특례제한법 §58①②). What does not fit is lost (§58③). `necessaryExpenses` includes it, so `bookExpenses` must not. 이월결손금, which lowers that limit, is not modelled.
     - It is `'0'` for RATE: 소득세법 시행령 §143③ lists what an estimated return may deduct, and donations are not in it. The part above 100,000 is then neither a credit nor an expense.
   - RATE: the expense method comes from `expenseMethodReason`:
     - New business (`businessStartYear == year`): SIMPLE when `revenue < bookkeepingThreshold` (NEW_BUSINESS), else STANDARD (CURRENT_REVENUE_ABOVE).
     - `previousYearRevenue` null: STANDARD (PREV_REVENUE_MISSING). `previousYearContractRevenue` is not substituted.
     - `previousYearRevenue < simpleThreshold`: SIMPLE when `revenue < bookkeepingThreshold` (PREV_REVENUE_BELOW), else STANDARD (CURRENT_REVENUE_ABOVE).
     - Otherwise STANDARD (PREV_REVENUE_ABOVE).
     - CURRENT_REVENUE_ABOVE: since the 2018 amendment of 소득세법 시행령 §143④, an ongoing business also loses the simple rate when the current year's revenue is at or above the 복식부기 threshold.
   - SIMPLE: expenses = `revenue × simpleRate`. Industries with an excess rate (`excessRate`, 940***) apply `min(revenue, 40M) × simpleRate + max(0, revenue − 40M) × excessRate`. `incomeAmount = revenue − expenses`.
   - STANDARD: `incomeAmount = min(revenue × (1 − appliedStandardRate), revenue × (1 − simpleRate) × multiplier)`. It assumes 주요경비 of 0. `appliedStandardRate` is `standardRate` and `multiplier` 2.8; for a 복식부기의무자 (`previousYearRevenue ≥ bookkeepingThreshold`) they are half of `standardRate` and 3.4, while `simpleRate` in the cap stays whole. `appliedStandardRate` is null for BOOK and SIMPLE.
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
   - 전자신고 10,000 when `electronicFiling` is on (20,000 through income year 2024).
   - 고향사랑기부금 (`hometownDonationCredit`): `min(donation, 100,000) × 100/110`, truncated. Anyone with business income is a 사업자 (소득세법 §1의2①5), freelancers included, so the 15–40% credits above 100,000 are not for this app's users; that part is an expense (step 3). Because local income tax is 10% of `determinedTax`, a 100,000 donation lowers the two together by about 100,000 (90,909 + 9,091).
   - General donations (기부금) are not included: a filer with only business income who files on an estimate (경비율) gets no donation credit.
   - `otherTaxCredits`.
8. **무기장가산세** (`noBookkeepingPenalty`): RATE and not a small business gives `calculatedTax × 20%`. A small business started this year, or had `previousYearRevenue < 48M`. `excludeNoBookkeepingPenalty: true` forces it to 0. This is a switch for a user who judges that no penalty applies, for example because they are a small business in a way the estimate cannot see.
9. **Tax.** `determinedTax = max(0, calculatedTax − reduction − credits) + penalty`, and `localTax = determinedTax × 10%`.
10. **Already paid.**
    - FREELANCER: `withheldTax = revenue × withholdingRate` and `withheldLocalTax = revenue × withholdingLocalRate` of the year's rule: 3% + 0.3% through 2026, 2% + 0.2% from 2027. VAT_INVOICE: 0. The law goes by the payment date, and a contract month is taken as paid in that month unless `paidNextMonth` is on (below).
    - `paidNextMonth`: December's work is paid next January, so its part is withheld at next year's rates: `withheldTax = (revenue − December amount) × withholdingRate + December amount × next year's withholdingRate`, truncated once, and the same for the local tax. The December amount is the `monthlyAmount` of the period that ends in December, 0 without one. Revenue does not move: a freelancer's income belongs to the earlier of the agreed payment day and the day the work was finished (소득세법 시행령 §48 8호), so to the year of the work. January is not adjusted either, since last December's pay belongs to last year.
    - `decemberDeposit`: the amount received next January for December, `December amount × (1 − next year's rates) − monthlyLaborInsurance`. Null unless `paidNextMonth`, FREELANCER, a contract in December and different rates next year, so today only for 2026. `periods[].monthlyDeposit` keeps this year's rate for every month.
    - `interimPrepayment = previousYearTax / 2`, or 0 when not given. Only the entered `previousYearTax` is used; `previousYearEstimatedTax` is not substituted. It is also 0 when the half is under 500,000 won: 소득세법 §86 4호 does not collect a 중간예납 that small (소액부징수), so the amount is paid with the May return instead.
11. **May payment.** `mayPayment = determinedTax − withheldTax − interimPrepayment` and `mayLocalPayment = localTax − withheldLocalTax`. A negative value is an expected refund and is returned as is.
12. **Reserve.** `reserveTotal = max(0, mayPayment + mayLocalPayment) + interimPrepayment`, and `reserveRate = reserveTotal / revenue` (6 decimals, truncated; 0 when revenue is 0).
13. **Monthly cash flow, per period** (`periods[]`: `start`, `end`, `months`, `monthlyAmount` and the fields below). The reserve is split by revenue share, so a month with a bigger contract sets aside more.
    - `monthlyReserve = ceil(monthlyAmount × reserveTotal / revenue)`, computed from the exact ratio rather than the truncated `reserveRate`.
    - `monthlyDeposit` = FREELANCER `monthlyAmount × (1 − withholdingRate − withholdingLocalRate)` (0.967 through 2026, 0.978 from 2027), VAT_INVOICE `× 1.1`, minus `monthlyLaborInsurance` (what the contractor actually pays in).
    - `monthlyVat` = VAT_INVOICE `monthlyAmount × 10%`, else 0.
    - `monthlyRemaining = monthlyDeposit − monthlyReserve − monthlyVat − monthlyExpenses`. It may be negative. `monthlyExpenses` and `expensesByKind` stay at the top level of `result`.

## Financial income (`financialIncome`)

A warning for 금융소득 종합과세 (2,000만 원 threshold) from paid and announced dividends only.

- `krwAmount` is the pre-tax `krwAmount` of the year's taxed dividends, paid or scheduled.
- For each NORMAL account (`isTaxedAccount`), `FinancialIncomeCalculator` calls `DividendHistoryCalculator.calculate(user, { from: 'YYYY-01-01', to: 'YYYY-12-31', accountId }, undefined, false)`.
  - It sums `months` items plus `scheduled` items, leaving out `taxFree` ones.
  - It goes account by account because an item with both NORMAL and ISA/IRP holdings would otherwise count its tax-free part as well.
  - `refresh = false` skips `SecurityRefresher`, so only stored dividends and exchange rates are used.
- `missingExchangeRate` is true when a taxed USD item has no `krwAmount`; that item is left out of the sum.
- `exceeds` is `krwAmount > 20,000,000`.
- The app has no interest income, so interest is not included. Neither are estimated dividends nor `otherFinancialIncome`; those are in the forecast below.

## Financial income forecast (`financialIncomeForecast`)

The year-end total of interest and dividends, and the extra tax when it passes 2,000만 원. It changes nothing in `result`: the extra amount is not added to `reserveTotal` or `monthlyReserve`.

### Total

`totalAmount = receivedAmount + expectedAmount + otherAmount`, before tax, in whole won.

- `receivedAmount`: taxed dividends paid up to today, by the rules of `financialIncome`.
- `expectedAmount` depends on the year, shown by `expectedBasis`:
  - This year: `FORECAST`. `DividendForecastCalculator.calculate` from tomorrow to 12-31, only the `accounts` shares with `taxed`. It is called with `refresh = false`, so no external API is called.
  - This year, but the forecast failed or took more than 5 seconds (`FORECAST_TIMEOUT_MS`): `FORECAST_FAILED`, announced dividends only. The rest of the response is unaffected.
  - A later year: `ANNOUNCED`, announced dividends only. The forecast covers 12 months from this month, so it would fill only part of that year.
  - A past year: `NONE`, 0.
- `otherAmount`: the setting's `otherFinancialIncome`, 0 without a setting.
- `foreignAmount`: the USD part of received and expected dividends. All of `otherAmount` counts as domestic income with 14% withheld.
- `domesticStockAmount`: the part of received and expected dividends that comes from KRW securities with `SecurityType.STOCK` (`isDomesticStock` in `apps/api/src/security/domestic-stock.ts`). `Security.type` is the Toss `securityType`, so ETFs, ETNs, REITs, infrastructure funds, foreign companies listed in Korea and depositary receipts are left out. `otherAmount` is never in it, because the app cannot tell what it is.
- `highDividendAmount`: the part of `domesticStockAmount` from companies an admin registered in `HighDividendCompany` for `year` (`admin.md`). `TaxFreeDividend` dividends are in neither amount, since they are not taxed.
- `missingExchangeRate`: a USD dividend without a rate is left out of the total.

### Extra tax (`additionalTax`)

Null without a setting or when `result` is null, because the business income is unknown. At 2,000만 원 or less every amount is 0 and `calculation` is null; the gross-up below never counts toward that test (§14④). Above it (`B` = `result`, `F` = `totalAmount`, each step truncated to whole won):

0. 배당가산 (§17③): the first 2,000만 원 is filled with interest, then dividends without gross-up, then domestic stock dividends (시행령 §116의2), so `excessDomesticStockAmount = min(domesticStockAmount, F − 2,000만)`. `grossUpAmount = excessDomesticStockAmount × grossUpRate`, 10% for dividends paid through 2026 and 11% from 2027.
1. 산출세액 = the larger of (소득세법 §62)
   - (가) `comprehensiveTax` = progressive tax on `comprehensiveTaxBase` + 2,000만 × 14%
   - (나) `separateTax` = `B.calculatedTax` + `F` × 14%
2. `comprehensiveTaxBase = max(0, max(0, B.incomeAmount − 노란우산공제) + (F − 2,000만) + grossUpAmount − other deductions)`. §62 adds the excess to the other income *amount*, not to its tax base, so deductions the business income cannot use reduce the excess. 노란우산공제 can only be taken from business income (조세특례제한법 §86의3). When the deductions fit in the business income this equals `B.taxBase + excess + grossUpAmount`.
   - 배당세액공제 (§56): `dividendTaxCredit = min(grossUpAmount, 산출세액 − (나))`, because the tax after this credit cannot go below (나) (§15 2호). It is 0 when (나) is the 산출세액.
3. `appliedTaxCredits = min(credits, tax not computed at 14% − startupReduction)`. The tax not computed at 14% is (가)'s progressive tax − `dividendTaxCredit`, or `B.calculatedTax` when the tax ends up at (나). §61 keeps the part taxed at the withholding rate out of the credit limit. The 연금계좌 rate (15% / 12%) is chosen again from business income + `F` + `grossUpAmount`.
4. `foreignTaxCredit = min(foreignAmount × 15%, 산출세액 × foreignAmount ÷ (B.incomeAmount + F + grossUpAmount), remaining tax)` (§57). It comes last, because it can be carried over (§60①). When the average tax rate is below 15%, part of the US tax is not credited, so extra tax can appear just above 2,000만 원 even in case (나).
5. `determinedTax = 산출세액 − dividendTaxCredit − startupReduction − appliedTaxCredits − foreignTaxCredit + noBookkeepingPenalty`.
6. `incomeTax = max(0, determinedTax − B.determinedTax − domesticWithheldTax)`, where `domesticWithheldTax` = domestic income × 14%. For US dividends nothing is withheld in Korea, because the 15% US tax exceeds 14% (§129④).
7. `localTax = incomeTax × 10%`, `totalAmount = incomeTax + localTax`. Domestic withholding of 1.4% and the 10% local credits for dividends (지방세특례제한법 §95) and foreign tax keep the same 10% ratio.
8. `reserveAmount` = how much `max(0, mayPayment + mayLocalPayment)` grows with `totalAmount`. An expected refund pays for the extra tax first.
9. `monthlyReserve = ceil(reserveAmount ÷ remainingMonths)`. `remainingMonths` counts this month through December: 1 in December, 12 for a later year, 0 for a past year (then `monthlyReserve` is null).

### High-dividend companies (`additionalTax.highDividendOption`)

Dividends of a 고배당기업 can be taxed separately when the user asks for it in the May return (조세특례제한법 §104의27). The app cannot know that choice, so every other `additionalTax` field, including `reserveAmount` and `monthlyReserve`, stays the amount when nothing is requested. `highDividendOption` is the amount when **all** of `highDividendAmount` is requested; it is null when `highDividendAmount` is 0.

- `separateTax`: progressive by bracket (`HIGH_DIVIDEND_BRACKETS`): 14% to 2,000만, 20% to 3억, 25% to 50억, 30% above. `withheldTax` = 14% already withheld.
- `remainingFinancialIncome` = `F − highDividendAmount`. It goes through the steps above again: the requested dividends count neither toward 2,000만 원 nor for the gross-up and 배당세액공제.
- `incomeTax = max(0, extra income tax on the rest + separateTax − withheldTax)`; the extra tax on the rest is taken before its own floor of 0. `localTax` is 10% (지방세특례제한법 §167의6).
- `difference = totalAmount − additionalTax.totalAmount` (negative = requesting is cheaper), and `betterChoice` is `APPLY`, `NOT_APPLY` or `SAME`.
- Requesting only some companies can be cheaper still (the form lists each dividend). That is not computed.
- The two published figures of 국세청 case 1 (2,586만 / 2,104만) leave the gross-up out. With it they are 2,326만 / 2,028만; a test covers both.

### Not included

The app cannot tell whether this applies, so the frontend should say it is missing:

- 고배당기업 dividends that no admin registered.

Simplified:

- `startupReduction`, `noBookkeepingPenalty` and 기장세액공제 stay at the business-only amounts. By law they follow business income's share of the combined tax (§56의2 for 기장세액공제), which differs a little.
- Every USD dividend is taken as taxed 15% abroad; other withholding rates (e.g. some ADRs) and 이월공제 of uncredited foreign tax are not modelled.
- Gross-up on a dividend that the law excludes cannot be told apart: a company taxed with 법인세 reductions for foreign investment or 제주 zones (시행령 §27의3①2), and a taxable capital-reserve dividend that no admin registered in `TaxFreeDividend`. For these the tax comes out too low.
- Income years through 2024 have `grossUpRate` `'0'`: the rate for 2023 was not checked, and 2024 shares its row. The tax is then too high rather than too low.
- All credits share the §61 limit in step 3. Interest taxed at other rates (e.g. 비영업대금 25%) is treated as 14%.
- `incomeTax` never goes below 0.

### Sources (checked 2026-12-28 unless noted)

| Rule | Source |
|---|---|
| Comparison of (가) and (나), 14% on 2,000만 원 | 소득세법 §62, text read at https://casenote.kr/법령/소득세법/제62조 (last amended 2018-12-31) |
| Foreign tax credit limit A × B ÷ C, 10-year carry-over | 소득세법 §57, https://casenote.kr/법령/소득세법/제57조 (last amended 2022-12-31); 시행령 §117 (only tax up to the treaty rate counts), https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lspttninfSeq=126638 |
| 배당가산 10% for dividends paid through 2026-12-31, 11% from 2027-01-01, and what is excluded | 소득세법 §17③, 법률 제21221호 부칙 §14 (and 제19933호 부칙 §14: the rate was cut from 2024), 시행령 §27의3; read at https://www.law.go.kr/법령/소득세법/(22151,20261222) on 2026-12-29 |
| Only dividends above 2,000만 원 get the credit, order of filling, credit cannot go below (나) | 소득세법 §56①④, §15 2호, §14④; 시행령 §116의2 — text read at law.go.kr on 2026-12-29 |
| Local income tax credit = 10% of the gross-up | 지방세특례제한법 §95 — text read at https://www.law.go.kr/법령/지방세특례제한법 on 2026-12-29 |
| Order: reduction, credits without carry-over, credits with carry-over | 소득세법 §60, https://casenote.kr/법령/소득세법/제60조 |
| Credit limit excludes tax at the withholding rate | 소득세법 §61②③, https://casenote.kr/법령/소득세법/제61조 (last amended 2024-12-31). The 시행령 that defines the excluded amount was not read — 확인 필요 |
| Foreign tax is deducted from Korean withholding, excess ignored | 소득세법 §129④, https://casenote.kr/법령/소득세법/제129조 (summary read) |
| 노란우산공제 only from business income | 조세특례제한법 §86의3①, https://casenote.kr/법령/조세특례제한법/제86조의3 |
| Local income tax credit = 10% of the foreign tax credit | 지방세특례제한법 §97, seen only in summaries of tax tribunal decisions — 확인 필요 |
| 고배당기업 분리과세: requirements, not added to 종합소득, request in the May return | 조세특례제한법 §104의27, 시행령 §104의24 — text read at https://www.law.go.kr/법령/조세특례제한법/(22152,20261222) on 2026-12-29 |
| 고배당기업 rates 14/20/25/30%; dividends paid 2026–2029; requested dividends left out of the 2,000만 원 test | 조세특례제한법 §104의27②, 국세청 press release 2026-03-09, https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2201&bbsId=1028&nttSn=1349597 |
| Local tax on 고배당기업 dividends = 10% of those rates | 지방세특례제한법 §167의6 — text read at law.go.kr on 2026-12-29 |
| A as the §62 산출세액 in the foreign credit limit | §57 says "산출세액 under §55"; using the §62 amount is an interpretation — 확인 필요 |

## Health insurance increase (`financialIncomeForecast.healthInsurance`)

How much a year of health insurance grows because of the year's financial income, an estimate for display. It is not added to any reserve. Null without a setting, when `healthInsuranceType` is null, or when `result` is null, because the business income is unknown.

1. `countedFinancialIncome` = `totalAmount` when it is above 1,000만 원 (`threshold`), all of it, else 0. Then every increase is 0.
2. Yearly income = `B.incomeAmount + countedFinancialIncome`, and `B.incomeAmount` alone for the comparison.
   - `REGIONAL`: all of it is charged.
   - `EMPLOYEE`: only the part above 2,000만 원 (보수 외 소득), and the worker pays all of it.
3. Monthly health premium = charged income ÷ 12 × `healthRate`, at most `monthlyLimit`. `REGIONAL` is at least `regionalMonthlyMinimum`, so with little business income the minimum already paid is not counted as an increase. Long-term care = that premium × `longTermCareRatio`. Both are truncated to whole won.
4. `healthInsurance` and `longTermCare` = the monthly difference × 12, `totalAmount` = their sum.
5. Income of `year` is charged from November of `year + 1` to October of `year + 2` (`appliedFrom`, `appliedTo`), so the rates of `year + 1` are used. `rateYear` is the row used: when it differs from `year + 1`, that year has no confirmed rates yet. The rates of the last ten months (`year + 2`) are not modelled.

Assumptions that are not settled:

- Dividends requested for 고배당기업 separate taxation are counted. The decree has no exception for them, but press reports say the ministry does not plan to charge them; no official document was found.
- The gross-up is not counted. The rule's wording ("소득세법 §17③에 따라 산정한 배당소득금액") reads as if it should be; how 공단 applies it was not confirmed.
- Foreign dividends count toward the 1,000만 원 test. Those not withheld in Korea may be charged even at 1,000만 원 or less.

Limits:

- The property premium is unknown, so the real limit and minimum, which apply to income and property together, can be reached earlier. 지역가입자 premiums are per household; other members' income is not included.
- 피부양자 (losing the status above 2,000만 원) and other non-salary income are not modelled.
- How 공단 truncates below 10 won was not confirmed.

| Value | Source |
|---|---|
| 건강보험료율 7.19% (2026, 2027) | 국민건강보험법 시행령 §44①, https://www.law.go.kr/법령/국민건강보험법시행령. That 2027 is frozen comes from news, https://www.kpanews.co.kr/news/articleView.html?idxno=543145, and matches the decree in force |
| 장기요양 13.14% (2026) / 13.90% (2027) of the health premium | 노인장기요양보험법 §9①, 시행령 §4 (0.9448% / 0.9994%, 대통령령 제37003호): the ratio is computed from the two rates |
| Monthly limit 4,591,740 (2026) / 4,715,790 (2027), minimum 20,160 | 보건복지부고시 제2025-222호 / 제2026-280호, https://www.law.go.kr/LSW/admRulInfoR.do?admRulSeq=2100000290764 |
| 1,000만 원 test, then all of it; business income after expenses; when income is charged | 국민건강보험법 시행규칙 §44, 시행령 §41 |
| Employee: 2,000만 원 deduction, paid in full by the worker | 국민건강보험법 §71, §76② |

These rows come from the rule research of 2026-12-29 (law texts read there); they were not read again for this code.

## Constants and sources (`tax-tables.ts`)

| Value | Source / status |
|---|---|
| 722000: simple 75.2%, standard 24.7%, no excess rate | 국세청 고시 제2026-14호 (2025년 귀속 경비율), https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2205&bbsId=1120&nttSn=1350024 — confirmed |
| 940909: simple 64.1%, excess 49.7%, standard 17.4% | Same notice — confirmed. It says that for 인적용역 (940***), revenue up to 40M uses the base rate and the part above uses the excess rate |
| Simple-rate threshold 36M (722000 정보통신업, 940909 인적용역) | 소득세법 시행령 §143④2 나목 (대통령령 제36973호) — confirmed at https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=293357&efYd=20261229&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0: 정보통신업, and 인적용역 of 부가가치세법 시행령 §42 1호. The current year's revenue must also be below the 복식부기 threshold |
| 복식부기 threshold 150M (722000) / 75M (940909) | 소득세법 시행령 §208⑤2 나목 (정보통신업) / 다목 (수리 및 기타 개인서비스업) — confirmed in the same decree |
| STANDARD multiplier 2.8 / 3.4 | 소득세법 시행규칙 §67 — confirmed at https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=286379&efYd=20260522&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0. The cap applies through income year 2027 (시행령 §143③1 단서); check for an extension before 2028 |
| 복식부기의무자 uses half of the 기준경비율 | 소득세법 시행령 §143③1 다목 (대통령령 제36973호) — confirmed at https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=293357&efYd=20261229&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0. Which year it started was not checked; it is applied to every year |
| 무기장가산세 = calculated tax × 20%, small business threshold 48M | 소득세법 §81의5, 시행령 §132④ (new business, or previous revenue below 48M) — confirmed. `revenue × 0.07%` is the 복식부기의무자 무신고가산세 floor, not the 무기장가산세, so it is not used. When a 복식부기의무자 files on an estimate it counts as not filing (소득세법 §70④, https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=280405&efYd=20260101&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0). Then the larger of the 무신고가산세 (20% of the tax due, at least `revenue × 0.07%`) and the 무기장가산세 is charged (국세기본법 §47의2①②⑥, https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=289999&efYd=20261002&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0), and when the tax office assesses the tax the 창업감면 is lost (조세특례제한법 §128②, https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=284389&efYd=20260918&chrClsCd=010202&urlMode=lsInfoP&ancYnChk=0). Neither is computed; the screen says so |
| 노란우산 limit (2025~): ≤40M 6M / ≤60M 5M / ≤100M 4M / above 2M (2017–2024: ≤40M 5M / ≤100M 3M / above 2M) | 조세특례제한법 §86의3① — confirmed in the amendment texts on law.go.kr: 법률 제20617호 and 제20778호 (the ≤60M tier; 부칙 §11: 공제부금 paid from 2025), earlier limits 법률 제14390호 |
| 중간예납 소액부징수: not collected under 500,000 won (`interimPrepaymentMinimum`) | 소득세법 §86 4호 — confirmed in summaries of the article. The 1,000-won truncation of the 중간예납 amount is not modelled |
| 고향사랑기부금: cap 5M → 20M from 2025; for a 사업자 only up to 100,000 is credited (100/110), the rest is an expense within income, no carry-over | 조세특례제한법 §58①–③ (법률 제22152호) and 소득세법 §1의2①5, read at https://www.law.go.kr/법령/조세특례제한법/(22152,20261222) on 2026-12-29. The MOIS page (https://mois.go.kr/frt/sub/a06/b06/hometownLovedonation/screen.do) confirms the 20M cap from 2025-01-01 |
| No donation expense in an estimated (경비율) return | 소득세법 시행령 §143③ lists only purchases, rent, wages and the expense rate. No 국세청 answer on 고향사랑기부금 was found, so the higher tax is shown — 확인 필요 |
| 노무제공자 본인 부담 고용·산재보험료의 사업소득 필요경비 산입 (BOOK에서 `laborInsuranceYear`를 경비로) | 근거 조문 미확인 (소득세법 §27 필요경비 계산 일반 원칙으로 추정) — 확인 필요. RATE does not add it, because the expense rate already stands for all expenses |
| 프리랜서 withholding 2% from 2027 (3% before) | 소득세법 §129①3 as amended by 법률 제22151호 (2026-12-22, in force 2027-01-01) and its 부칙 §16 (income paid from the enforcement date), read at https://www.law.go.kr/법령/소득세법/(22151,20261222) on 2026-12-29. The 3% (medical services, insurance and door-to-door sales, drink delivery) and 20% (foreign athletes) exceptions do not cover 940909 (computer programmer). 722000 issues tax invoices and has nothing withheld. Local income tax is 10% of it: 지방세법 §103의13① |
| Withholding by payment date, no deemed payment for this work (`paidNextMonth`) | 소득세법 §144① (withheld when paying) and 법률 제22151호 부칙 §16 (§129①3 applies to income paid from 2027-01-01). The rules that treat unpaid income as paid cover dividends (§131), wages (§135), retirement pay (§147) and business income settled at year-end (§144의5), which is only insurance agents, door-to-door sales and drink delivery (§73①4, 시행령 §137); 940909 is in none of them. Read at https://www.law.go.kr/법령/소득세법/(22151,20261222) on 2026-12-29 |
| 전자신고 10,000 for returns filed from 2026-02-27, i.e. from income year 2025 | 조세특례제한법 §104의8①, 시행령 §104의5②1 (amended 2026-02-27), read at https://www.law.go.kr/법령/조세특례제한법시행령 |
| 2027 brackets, basic deduction, 노란우산, 연금계좌, 표준세액공제 the same as 2026 | 소득세법 §50, §55, §59의3, §59의4⑨ and 조세특례제한법 §86의3, versions in force 2027-01-01 |
| Progressive rates (2023~), 연금계좌 credit (6M / 9M, 15% / 12%, 45M), 기장세액공제 20% capped at 1M, 표준세액공제 70,000, 전자신고 20,000 (through income year 2024), 청년창업 reduction 5 years | 소득세법, 조세특례제한법 — general rules, not checked against a notice |

- Years: a year-keyed table uses the latest year ≤ `year`, falling back to the oldest year (`tableYearFor`). `INDUSTRY_RATES` only has 2025, so other years use 2025 rates as well: the 2026 rates are announced by the end of March 2027. A year whose rules were checked gets its own row even when nothing changed, because `taxRuleYear` reports the row.
- Not modelled:
  - 청년 IRP contributions at 15% from 2027 (소득세법 §59의3): the app does not know the user's age, and the decree that defines 청년 was not found.
  - 최저한세.
  - 주요경비 (STANDARD).
  - 성실신고확인 thresholds.
  - Health insurance the user pays, outside BOOK (the increase caused by financial income is above).
