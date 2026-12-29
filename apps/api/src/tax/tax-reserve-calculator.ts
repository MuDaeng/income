import { Decimal } from 'decimal.js';
import {
  BusinessType,
  ExpenseMode,
  MonthlyExpenseKind,
  monthCount,
  sumDecimals,
  toKrw,
  truncateRate,
} from '@app/common';
import {
  DEFAULT_TAX_TABLES,
  type IncomeTaxRule,
  tableYearFor,
  type TaxBracket,
  type TaxTables,
  valueForYear,
} from './tax-tables.js';

/** 필요경비 계산 방식 */
export enum ExpenseMethod {
  /** 단순경비율 */
  SIMPLE = 'SIMPLE',
  /** 기준경비율 (주요경비 0 가정) */
  STANDARD = 'STANDARD',
  /** 장부 (실제 경비) */
  BOOK = 'BOOK',
}

/** 경비 계산 방식을 고른 이유 */
export enum ExpenseMethodReason {
  /** 개업 연도이고 수입이 복식부기의무 기준 미만 → 단순경비율 */
  NEW_BUSINESS = 'NEW_BUSINESS',
  /** 직전연도 수입이 단순경비율 기준 미만 → 단순경비율 */
  PREV_REVENUE_BELOW = 'PREV_REVENUE_BELOW',
  /** 직전연도 수입을 입력하지 않았고 신규도 아님 → 기준경비율 */
  PREV_REVENUE_MISSING = 'PREV_REVENUE_MISSING',
  /** 직전연도 수입이 단순경비율 기준 이상 → 기준경비율 */
  PREV_REVENUE_ABOVE = 'PREV_REVENUE_ABOVE',
  /** 단순경비율 요건은 맞지만 해당연도 수입이 복식부기의무 기준 이상 → 기준경비율 */
  CURRENT_REVENUE_ABOVE = 'CURRENT_REVENUE_ABOVE',
  /** 장부 경비 (expenseMode BOOK) */
  BOOK = 'BOOK',
}

/** 계산에 필요한 설정 값 (TaxReserveSetting과 같은 이름, 금액은 decimal 문자열) */
export interface TaxReserveSettingInput {
  businessType: BusinessType;
  occupation: string;
  businessStartYear: number;
  previousYearRevenue: string | null;
  expenseMode: ExpenseMode;
  bookExpenses: string;
  dependents: number;
  yellowUmbrella: string;
  otherDeductions: string;
  startupReductionRate: number;
  startupReductionStartYear: number | null;
  pensionSavings: string;
  irpContribution: string;
  doubleEntryBookkeeping: boolean;
  electronicFiling: boolean;
  otherTaxCredits: string;
  previousYearTax: string | null;
  hometownDonation: string;
  excludeNoBookkeepingPenalty: boolean;
  /** 노무제공자 고용·산재보험 본인 부담분 반영 (계약별 월 보험료) */
  laborInsurance: boolean;
  /** 대금을 일한 다음 달에 받는지 (12월분은 다음 해 원천징수율) */
  paidNextMonth: boolean;
}

/**
 * 계약 하나: start~end('YYYY-MM', 둘 다 포함, end null = 종료 미정) 동안 매달 monthlyAmount(공급가액).
 * employmentInsurance·industrialAccidentInsurance는 그 계약에서 떼는 노무제공자 본인 부담 월 보험료
 */
export interface ContractInput {
  start: string;
  end: string | null;
  monthlyAmount: string;
  employmentInsurance: string;
  industrialAccidentInsurance: string;
}

export interface MonthlyExpenseInput {
  kind: MonthlyExpenseKind;
  monthlyAmount: string;
}

/** 종류별 월 지출 합계 */
export interface ExpenseKindSum {
  kind: MonthlyExpenseKind;
  amount: string;
}

/** 조회 연도 안으로 자른 계약 구간 하나의 월 현금흐름 */
export interface TaxReservePeriod {
  start: string;
  end: string;
  months: number;
  monthlyAmount: string;
  monthlyLaborInsurance: string;
  monthlyDeposit: string;
  monthlyReserve: string;
  monthlyVat: string;
  monthlyRemaining: string;
}

/** 계산 결과. 금액은 원 단위 정수 문자열(버림, 구간 monthlyReserve만 올림), 비율은 소수 문자열 */
export interface TaxReserveResult {
  /** 계산에 쓴 세법 표의 연도. 조회 연도보다 앞이면 그 해 규칙이 아직 없어 이전 연도 규칙을 쓴 것 */
  taxRuleYear: number;
  /** 계산에 쓴 업종 경비율 표의 귀속연도 */
  expenseRateYear: number;
  months: number;
  revenue: string;
  industryCode: string;
  expenseMethod: ExpenseMethod;
  expenseMethodReason: ExpenseMethodReason;
  simpleRate: string;
  excessRate: string | null;
  standardRate: string;
  /** 계산에 쓴 기준경비율. 복식부기의무자는 standardRate의 2분의 1, 기준경비율로 계산하지 않았으면 null */
  appliedStandardRate: string | null;
  multiplier: string | null;
  simpleThreshold: string;
  bookkeepingThreshold: string;
  necessaryExpenses: string;
  incomeAmount: string;
  pensionYear: string;
  healthYear: string;
  laborInsuranceYear: string;
  basicDeduction: string;
  pensionDeduction: string;
  yellowUmbrellaLimit: string;
  yellowUmbrellaDeduction: string;
  otherDeductions: string;
  totalDeductions: string;
  taxBase: string;
  taxRate: string;
  progressiveDeduction: string;
  calculatedTax: string;
  startupReductionApplied: boolean;
  startupReduction: string;
  pensionCreditRate: string;
  pensionCredit: string;
  bookkeepingCredit: string;
  standardCredit: string;
  electronicFilingCredit: string;
  hometownDonationCredit: string;
  hometownDonationExpense: string;
  otherTaxCredits: string;
  totalTaxCredits: string;
  appliedTaxCredits: string;
  noBookkeepingPenalty: string;
  determinedTax: string;
  localTax: string;
  withheldTax: string;
  withheldLocalTax: string;
  decemberDeposit: string | null;
  interimPrepayment: string;
  mayPayment: string;
  mayLocalPayment: string;
  reserveTotal: string;
  reserveRate: string;
  monthlyExpenses: string;
  expensesByKind: ExpenseKindSum[];
  periods: TaxReservePeriod[];
}

/** 소수 비율 문자열 (뒤 0 제거, '0.24') */
const rate = (value: Decimal.Value): string => new Decimal(value).toString();

const min = (a: Decimal.Value, b: Decimal.Value): Decimal => Decimal.min(a, b);
export const max0 = (value: Decimal.Value): Decimal => Decimal.max(0, value);

/**
 * 계약 기간('YYYY-MM' ~ 'YYYY-MM', 종료 null = 끝 없음)을 year 안으로 자른 구간과 개월 수.
 * 겹치지 않으면 null
 */
export const clipToYear = (
  year: number,
  start: string,
  end: string | null,
): { start: string; end: string; months: number } | null => {
  const yearStart = `${year}-01`;
  const yearEnd = `${year}-12`;
  const from = start > yearStart ? start : yearStart;
  const to = end === null || end > yearEnd ? yearEnd : end;
  return from > to ? null : { start: from, end: to, months: monthCount(from, to) };
};

/**
 * 계약만으로 정해지는 year의 수입 (계산 1단계): year 안으로 자른 구간(시작 월 순), 개월 수 합계,
 * revenue = Σ(월 계약금 × 구간 개월 수). 겹치는 계약이 없으면 null. 설정이 필요 없다.
 * 구간의 monthlyLaborInsurance는 그 계약의 고용 + 산재 월 보험료 (수입에는 영향 없음, 설정 laborInsurance가 켜졌을 때만 계산에 쓴다)
 */
export const contractRevenueOf = (year: number, contracts: ContractInput[]) => {
  const periods = contracts
    .flatMap((contract) => {
      const period = clipToYear(year, contract.start, contract.end);
      return period
        ? [
            {
              ...period,
              monthlyAmount: toKrw(contract.monthlyAmount),
              monthlyLaborInsurance: toKrw(
                new Decimal(contract.employmentInsurance).plus(contract.industrialAccidentInsurance),
              ),
            },
          ]
        : [];
    })
    .sort((a, b) => a.start.localeCompare(b.start));
  if (periods.length === 0) {
    return null;
  }
  return {
    periods,
    months: periods.reduce((sum, period) => sum + period.months, 0),
    revenue: sumDecimals(
      periods.map((period) => toKrw(new Decimal(period.monthlyAmount).times(period.months))),
    ),
  };
};

/** 연간 지출 = 종류별 월 합계 × 12 */
const yearlyOf = (sums: ExpenseKindSum[], kind: MonthlyExpenseKind): string =>
  toKrw(
    new Decimal(sums.find((sum) => sum.kind === kind)?.amount ?? 0).times(12),
  );

/** 노란우산공제 소득공제 한도 (사업소득금액 구간) */
const yellowUmbrellaLimitOf = (rule: IncomeTaxRule, incomeAmount: Decimal): string =>
  (
    rule.yellowUmbrellaLimits.find(
      ({ upTo }) => upTo === null || incomeAmount.lte(upTo),
    ) ?? rule.yellowUmbrellaLimits[rule.yellowUmbrellaLimits.length - 1]
  ).limit;

/**
 * 사업자의 고향사랑기부금 세액공제 (조세특례제한법 §58①): 10만 원까지만 100/110.
 * 10만 원 초과분은 세액공제가 아니라 필요경비 (hometownDonationExpenseOf)
 */
const hometownDonationCreditOf = (rule: IncomeTaxRule, donation: Decimal.Value): string =>
  toKrw(min(donation, rule.hometownDonationCreditUpTo).times(100).div(110));

/** 필요경비로 빼는 고향사랑기부금: 연 상한까지의 10만 원 초과분, 기부금을 빼기 전 소득금액 안에서 */
const hometownDonationExpenseOf = (
  rule: IncomeTaxRule,
  donation: Decimal.Value,
  incomeBefore: Decimal,
): string =>
  toKrw(
    min(
      max0(min(donation, rule.hometownDonationLimit).minus(rule.hometownDonationCreditUpTo)),
      max0(incomeBefore),
    ),
  );

/** 프리랜서 원천징수율 = 소득세 + 지방소득세 */
const totalWithholdingRateOf = (rule: IncomeTaxRule): Decimal =>
  new Decimal(rule.withholdingRate).plus(rule.withholdingLocalRate);

/** 원천징수하고 받는 금액 (원 단위 버림) */
const depositAfterWithholding = (rule: IncomeTaxRule, amount: Decimal.Value): Decimal =>
  new Decimal(toKrw(new Decimal(1).minus(totalWithholdingRateOf(rule)).times(amount)));

/** 과세표준이 속한 누진세율 구간 */
const bracketOf = (brackets: TaxBracket[], taxBase: Decimal) =>
  brackets.find(({ upTo }) => upTo === null || taxBase.lte(upTo)) ??
  brackets[brackets.length - 1];

/** 과세표준의 산출세액 = 과세표준 × 세율 − 누진공제 (원 단위 버림) */
export const progressiveTaxOf = (brackets: TaxBracket[], taxBase: Decimal): Decimal => {
  const { rate: bracketRate, deduction } = bracketOf(brackets, taxBase);
  return new Decimal(toKrw(max0(taxBase.times(bracketRate).minus(deduction))));
};

/** 연금계좌 세액공제. 공제율은 종합소득금액이 기준 이하인지로 정한다 */
export const pensionCreditOf = (
  rule: IncomeTaxRule,
  setting: Pick<TaxReserveSettingInput, 'pensionSavings' | 'irpContribution'>,
  totalIncome: Decimal,
): { rate: string; credit: string } => {
  const creditBase = min(
    min(setting.pensionSavings, rule.pensionSavingsLimit).plus(setting.irpContribution),
    rule.pensionTotalLimit,
  );
  const creditRate = totalIncome.lte(rule.pensionCreditIncomeThreshold)
    ? rule.pensionCreditHighRate
    : rule.pensionCreditLowRate;
  return { rate: creditRate, credit: toKrw(creditBase.times(creditRate)) };
};

/**
 * 한 해의 세금 적립액과 계약 구간별 월 남는 돈 (추정치). year와 겹치는 계약이 없으면 null.
 * 직종·경비율·세율은 tables에서만 읽으므로 특정 직종을 모른다. 단계별 식은 docs/api/tax-reserve.md
 */
export const calculateTaxReserve = (
  year: number,
  setting: TaxReserveSettingInput,
  contracts: ContractInput[],
  expenses: MonthlyExpenseInput[],
  tables: TaxTables = DEFAULT_TAX_TABLES,
): TaxReserveResult | null => {
  // 1. 수입: year와 겹치는 계약 구간만 (시작 월 순)
  const contractRevenue = contractRevenueOf(year, contracts);
  if (contractRevenue === null) {
    return null;
  }
  const { periods: clipped, months, revenue } = contractRevenue;
  const rule = valueForYear(tables.incomeTaxRules, year);

  // 2. 월 지출 (종류별 합계, 국민연금·건강보험 연액)
  const expensesByKind: ExpenseKindSum[] = Object.values(MonthlyExpenseKind).map(
    (kind) => ({
      kind,
      amount: toKrw(
        sumDecimals(
          expenses.filter((e) => e.kind === kind).map((e) => e.monthlyAmount),
        ),
      ),
    }),
  );
  const monthlyExpenses = toKrw(sumDecimals(expensesByKind.map((e) => e.amount)));
  const pensionYear = yearlyOf(expensesByKind, MonthlyExpenseKind.NATIONAL_PENSION);
  const healthYear = yearlyOf(expensesByKind, MonthlyExpenseKind.HEALTH_INSURANCE);
  // 노무제공자 고용·산재보험 본인 부담분 (옵션이 꺼져 있으면 0): 구간 월 보험료 × 구간 개월 수
  const monthlyLaborInsuranceOf = (period: { monthlyLaborInsurance: string }): string =>
    setting.laborInsurance ? period.monthlyLaborInsurance : '0';
  const laborInsuranceYear = toKrw(
    sumDecimals(
      clipped.map((period) =>
        toKrw(new Decimal(monthlyLaborInsuranceOf(period)).times(period.months)),
      ),
    ),
  );

  // 3. 소득금액
  const occupation = tables.occupations[setting.occupation];
  if (!occupation) {
    throw new Error(`직종 표에 없는 직종입니다: ${setting.occupation}`);
  }
  const industryCode = occupation.industryCode[setting.businessType];
  const industryRate = valueForYear(tables.industryRates, year)[industryCode];
  if (!industryRate) {
    throw new Error(`경비율 표에 없는 업종코드입니다: ${industryCode}`);
  }
  const previousYearRevenue =
    setting.previousYearRevenue === null ? null : new Decimal(setting.previousYearRevenue);
  const isNewBusiness = setting.businessStartYear === year;

  let expenseMethod: ExpenseMethod;
  let reason: ExpenseMethodReason;
  let multiplier: string | null = null;
  let appliedStandardRate: Decimal | null = null;
  let incomeAmount: Decimal;
  // 경비율(추계) 신고는 정해진 경비율 외에 기부금을 필요경비로 뺄 수 없다
  let hometownDonationExpense = '0';
  if (setting.expenseMode === ExpenseMode.BOOK) {
    expenseMethod = ExpenseMethod.BOOK;
    reason = ExpenseMethodReason.BOOK;
    const incomeBeforeDonation = revenue
      .minus(setting.bookExpenses)
      .minus(healthYear)
      .minus(laborInsuranceYear);
    hometownDonationExpense = hometownDonationExpenseOf(
      rule,
      setting.hometownDonation,
      incomeBeforeDonation,
    );
    incomeAmount = incomeBeforeDonation.minus(hometownDonationExpense);
  } else {
    const belowBookkeeping = revenue.lt(industryRate.bookkeepingThreshold);
    if (isNewBusiness) {
      reason = belowBookkeeping
        ? ExpenseMethodReason.NEW_BUSINESS
        : ExpenseMethodReason.CURRENT_REVENUE_ABOVE;
    } else if (previousYearRevenue === null) {
      reason = ExpenseMethodReason.PREV_REVENUE_MISSING;
    } else if (previousYearRevenue.lt(industryRate.simpleThreshold)) {
      reason = belowBookkeeping
        ? ExpenseMethodReason.PREV_REVENUE_BELOW
        : ExpenseMethodReason.CURRENT_REVENUE_ABOVE;
    } else {
      reason = ExpenseMethodReason.PREV_REVENUE_ABOVE;
    }
    const simple =
      reason === ExpenseMethodReason.NEW_BUSINESS ||
      reason === ExpenseMethodReason.PREV_REVENUE_BELOW;
    if (simple) {
      expenseMethod = ExpenseMethod.SIMPLE;
      // 초과율이 있는 업종(인적용역)은 4,000만 원 초과분에 초과율, 없으면 전액 기본율
      const base =
        industryRate.excessRate === null
          ? revenue
          : min(revenue, rule.simpleRateExcessBase);
      const expense = base
        .times(industryRate.simpleRate)
        .plus(
          industryRate.excessRate === null
            ? 0
            : max0(revenue.minus(rule.simpleRateExcessBase)).times(industryRate.excessRate),
        );
      incomeAmount = revenue.minus(toKrw(expense));
    } else {
      expenseMethod = ExpenseMethod.STANDARD;
      const doubleEntry =
        previousYearRevenue !== null &&
        previousYearRevenue.gte(industryRate.bookkeepingThreshold);
      multiplier = doubleEntry
        ? rule.doubleEntryStandardMultiplier
        : rule.standardMultiplier;
      // 복식부기의무자는 기준경비율의 2분의 1만 뺀다 (소득세법 시행령 제143조 제3항 제1호 다목). 상한 비교의 단순경비율은 줄이지 않는다
      appliedStandardRate = new Decimal(industryRate.standardRate).div(doubleEntry ? 2 : 1);
      incomeAmount = min(
        revenue.times(new Decimal(1).minus(appliedStandardRate)),
        revenue
          .times(new Decimal(1).minus(industryRate.simpleRate))
          .times(multiplier),
      );
    }
  }
  incomeAmount = new Decimal(toKrw(max0(incomeAmount)));
  const necessaryExpenses = toKrw(revenue.minus(incomeAmount));

  // 4. 소득공제·과세표준
  const basicDeduction = toKrw(
    new Decimal(rule.basicDeductionPerPerson).times(setting.dependents),
  );
  const yellowUmbrellaLimit = yellowUmbrellaLimitOf(rule, incomeAmount);
  const yellowUmbrellaDeduction = toKrw(min(setting.yellowUmbrella, yellowUmbrellaLimit));
  const otherDeductions = toKrw(setting.otherDeductions);
  const totalDeductions = toKrw(
    sumDecimals([basicDeduction, pensionYear, yellowUmbrellaDeduction, otherDeductions]),
  );
  const taxBase = new Decimal(toKrw(max0(incomeAmount.minus(totalDeductions))));

  // 5. 산출세액
  const bracket = bracketOf(rule.brackets, taxBase);
  const calculatedTax = progressiveTaxOf(rule.brackets, taxBase);

  // 6. 청년창업 세액감면
  const reductionStart = setting.startupReductionStartYear;
  const startupReductionApplied =
    setting.startupReductionRate > 0 &&
    reductionStart !== null &&
    reductionStart <= year &&
    year <= reductionStart + rule.startupReductionYears - 1;
  const startupReduction = startupReductionApplied
    ? toKrw(calculatedTax.times(setting.startupReductionRate).div(100))
    : '0';

  // 7. 세액공제 (감면 후 세액 한도)
  const { rate: pensionCreditRate, credit: pensionCredit } = pensionCreditOf(
    rule,
    setting,
    incomeAmount,
  );
  const bookkeepingCredit =
    setting.expenseMode === ExpenseMode.BOOK && setting.doubleEntryBookkeeping
      ? toKrw(
          min(calculatedTax.times(rule.bookkeepingCreditRate), rule.bookkeepingCreditLimit),
        )
      : '0';
  const standardCredit = rule.standardCredit;
  const electronicFilingCredit = setting.electronicFiling
    ? rule.electronicFilingCredit
    : '0';
  const hometownDonationCredit = hometownDonationCreditOf(rule, setting.hometownDonation);
  const otherTaxCredits = toKrw(setting.otherTaxCredits);
  const totalTaxCredits = sumDecimals([
    hometownDonationCredit,
    pensionCredit,
    bookkeepingCredit,
    standardCredit,
    electronicFilingCredit,
    otherTaxCredits,
  ]);
  const taxAfterReduction = calculatedTax.minus(startupReduction);
  const appliedTaxCredits = min(totalTaxCredits, taxAfterReduction);

  // 무기장가산세: 경비율(추계)이고 소규모사업자(신규, 직전연도 수입 4,800만 원 미만)가 아니면 산출세액 × 20%
  const smallBusiness =
    isNewBusiness ||
    (previousYearRevenue !== null &&
      previousYearRevenue.lt(rule.smallBusinessThreshold));
  // excludeNoBookkeepingPenalty: 사용자가 가산세가 없다고 판단해 끈 경우
  const noBookkeepingPenalty =
    setting.expenseMode === ExpenseMode.RATE &&
    !smallBusiness &&
    !setting.excludeNoBookkeepingPenalty
      ? toKrw(calculatedTax.times(rule.noBookkeepingPenaltyRate))
      : '0';

  const determinedTax = new Decimal(
    toKrw(max0(taxAfterReduction.minus(appliedTaxCredits)).plus(noBookkeepingPenalty)),
  );
  const localTax = toKrw(determinedTax.times(rule.localTaxRate));

  // 8. 기납부
  const freelancer = setting.businessType === BusinessType.FREELANCER;
  // 원천징수는 지급하는 날의 세율이라, 다음 달에 받으면 12월분만 다음 해 세율로 뗀다 (수입은 일한 해 그대로)
  const december = setting.paidNextMonth
    ? clipped.find((period) => period.end === `${year}-12`)
    : undefined;
  const decemberAmount = new Decimal(december?.monthlyAmount ?? 0);
  const nextRule = valueForYear(tables.incomeTaxRules, year + 1);
  const withheldOf = (rateOf: (row: IncomeTaxRule) => string): string =>
    freelancer
      ? toKrw(
          revenue
            .minus(decemberAmount)
            .times(rateOf(rule))
            .plus(decemberAmount.times(rateOf(nextRule))),
        )
      : '0';
  const withheldTax = withheldOf((row) => row.withholdingRate);
  const withheldLocalTax = withheldOf((row) => row.withholdingLocalRate);
  const decemberDeposit =
    december && freelancer && !totalWithholdingRateOf(nextRule).eq(totalWithholdingRateOf(rule))
      ? depositAfterWithholding(nextRule, december.monthlyAmount)
          .minus(monthlyLaborInsuranceOf(december))
          .toFixed(0)
      : null;
  // 중간예납 = 전년도 결정세액의 1/2. 50만 원 미만이면 걷지 않아 5월에 한꺼번에 낸다 (소액부징수)
  const halfOfPreviousTax =
    setting.previousYearTax === null ? '0' : toKrw(new Decimal(setting.previousYearTax).div(2));
  const interimPrepayment = new Decimal(halfOfPreviousTax).lt(rule.interimPrepaymentMinimum)
    ? '0'
    : halfOfPreviousTax;

  // 9~10. 5월 납부(음수 = 환급)와 적립액
  const mayPayment = determinedTax.minus(withheldTax).minus(interimPrepayment);
  const mayLocalPayment = new Decimal(localTax).minus(withheldLocalTax);
  const reserveTotal = max0(mayPayment.plus(mayLocalPayment)).plus(interimPrepayment);
  // 적립을 수입 비율로 나눈다 (수입 0이면 0)
  const reserveRate = revenue.isZero() ? new Decimal(0) : reserveTotal.div(revenue);

  // 11. 계약 구간별 월 현금흐름
  const periods: TaxReservePeriod[] = clipped.map((period) => {
    const monthlyAmount = new Decimal(period.monthlyAmount);
    const monthlyLaborInsurance = monthlyLaborInsuranceOf(period);
    const monthlyReserve = revenue.isZero()
      ? new Decimal(0)
      : monthlyAmount.times(reserveTotal).div(revenue).ceil();
    const monthlyDeposit = (
      freelancer
        ? depositAfterWithholding(rule, monthlyAmount)
        : new Decimal(toKrw(monthlyAmount.times(new Decimal(1).plus(rule.vatRate))))
    )
      .minus(monthlyLaborInsurance)
      .toFixed(0);
    const monthlyVat = freelancer ? '0' : toKrw(monthlyAmount.times(rule.vatRate));
    return {
      start: period.start,
      end: period.end,
      months: period.months,
      monthlyAmount: period.monthlyAmount,
      monthlyLaborInsurance,
      monthlyDeposit,
      monthlyReserve: monthlyReserve.toFixed(0),
      monthlyVat,
      monthlyRemaining: new Decimal(monthlyDeposit)
        .minus(monthlyReserve)
        .minus(monthlyVat)
        .minus(monthlyExpenses)
        .toFixed(0),
    };
  });

  return {
    taxRuleYear: tableYearFor(tables.incomeTaxRules, year),
    expenseRateYear: tableYearFor(tables.industryRates, year),
    months,
    revenue: revenue.toFixed(0),
    industryCode,
    expenseMethod,
    expenseMethodReason: reason,
    simpleRate: rate(industryRate.simpleRate),
    excessRate: industryRate.excessRate === null ? null : rate(industryRate.excessRate),
    standardRate: rate(industryRate.standardRate),
    appliedStandardRate: appliedStandardRate === null ? null : rate(appliedStandardRate),
    multiplier,
    simpleThreshold: toKrw(industryRate.simpleThreshold),
    bookkeepingThreshold: toKrw(industryRate.bookkeepingThreshold),
    necessaryExpenses,
    incomeAmount: incomeAmount.toFixed(0),
    pensionYear,
    healthYear,
    laborInsuranceYear,
    basicDeduction,
    pensionDeduction: pensionYear,
    yellowUmbrellaLimit: toKrw(yellowUmbrellaLimit),
    yellowUmbrellaDeduction,
    otherDeductions,
    totalDeductions,
    taxBase: taxBase.toFixed(0),
    taxRate: rate(bracket.rate),
    progressiveDeduction: toKrw(bracket.deduction),
    calculatedTax: calculatedTax.toFixed(0),
    startupReductionApplied,
    startupReduction,
    pensionCreditRate: rate(pensionCreditRate),
    pensionCredit,
    bookkeepingCredit,
    standardCredit: toKrw(standardCredit),
    electronicFilingCredit: toKrw(electronicFilingCredit),
    hometownDonationCredit,
    hometownDonationExpense,
    otherTaxCredits,
    totalTaxCredits: toKrw(totalTaxCredits),
    appliedTaxCredits: toKrw(appliedTaxCredits),
    noBookkeepingPenalty,
    determinedTax: determinedTax.toFixed(0),
    localTax,
    withheldTax,
    withheldLocalTax,
    decemberDeposit,
    interimPrepayment,
    mayPayment: mayPayment.toFixed(0),
    mayLocalPayment: mayLocalPayment.toFixed(0),
    reserveTotal: reserveTotal.toFixed(0),
    reserveRate: rate(truncateRate(reserveRate)),
    monthlyExpenses,
    expensesByKind,
    periods,
  };
};
