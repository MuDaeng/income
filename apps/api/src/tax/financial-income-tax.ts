import { Decimal } from 'decimal.js';
import { Currency, DIVIDEND_TAX_RATES, toKrw } from '@app/common';
import {
  max0,
  pensionCreditOf,
  progressiveTaxOf,
  type TaxReserveResult,
  type TaxReserveSettingInput,
} from './tax-reserve-calculator.js';
import {
  DEFAULT_TAX_TABLES,
  FINANCIAL_INCOME_THRESHOLD,
  FINANCIAL_INCOME_WITHHOLDING_RATE,
  HIGH_DIVIDEND_BRACKETS,
  type IncomeTaxRule,
  type TaxTables,
  valueForYear,
} from './tax-tables.js';

/** 비교과세에서 큰 쪽으로 정해진 산출세액 */
export enum FinancialIncomeTaxMethod {
  /** (가) 2,000만 원 초과분을 다른 종합소득과 합쳐 기본세율 */
  COMPREHENSIVE = 'COMPREHENSIVE',
  /** (나) 금융소득 전체에 14% */
  SEPARATE = 'SEPARATE',
}

/** 고배당기업 배당의 분리과세 신청이 유리한지 (추가 세금 비교) */
export enum HighDividendChoice {
  /** 전부 신청하는 쪽이 적다 */
  APPLY = 'APPLY',
  /** 신청하지 않는 쪽이 적다 */
  NOT_APPLY = 'NOT_APPLY',
  SAME = 'SAME',
}

/** 한 해의 금융소득 (세전, 원) */
export interface FinancialIncomeInput {
  /** 국내에서 14%가 원천징수된 것으로 보는 이자·배당 */
  domesticAmount: string;
  /** 현지에서 15%가 원천징수된 해외 배당 */
  foreignAmount: string;
  /** domesticAmount 중 국내 개별주식 배당 (배당가산 대상) */
  domesticStockAmount: string;
  /** domesticStockAmount 중 고배당기업 배당 (5월 신고 때 분리과세를 신청할 수 있음) */
  highDividendAmount: string;
}

/** 추가 세금의 계산 근거. 금액은 원 단위 정수 문자열 */
export interface FinancialIncomeTaxCalculation {
  excessAmount: string;
  /** 초과분에 든 국내 개별주식 배당 */
  excessDomesticStockAmount: string;
  grossUpRate: string;
  grossUpAmount: string;
  comprehensiveTaxBase: string;
  comprehensiveTax: string;
  separateTax: string;
  method: FinancialIncomeTaxMethod;
  calculatedTax: string;
  dividendTaxCredit: string;
  startupReduction: string;
  appliedTaxCredits: string;
  foreignTaxPaid: string;
  foreignTaxCreditLimit: string;
  foreignTaxCredit: string;
  noBookkeepingPenalty: string;
  determinedTax: string;
  baseDeterminedTax: string;
  domesticWithheldTax: string;
}

/** 고배당기업 배당 전부를 분리과세로 신청했을 때. 금액은 원 단위 정수 문자열 */
export interface HighDividendOption {
  separateTax: string;
  withheldTax: string;
  /** 신청하고 남은 금융소득 (2,000만 원 판정 대상) */
  remainingFinancialIncome: string;
  incomeTax: string;
  localTax: string;
  totalAmount: string;
  /** totalAmount − 신청하지 않았을 때의 totalAmount (음수 = 신청이 유리) */
  difference: string;
  betterChoice: HighDividendChoice;
}

export interface FinancialIncomeTax {
  incomeTax: string;
  localTax: string;
  totalAmount: string;
  /** 추가로 모을 금액. 기존 계산이 환급 예상이면 그 환급금으로 먼저 낸다 */
  reserveAmount: string;
  remainingMonths: number;
  monthlyReserve: string | null;
  /** 금융소득이 2,000만 원 이하면 null */
  calculation: FinancialIncomeTaxCalculation | null;
  /** 고배당기업 배당이 없으면 null */
  highDividendOption: HighDividendOption | null;
}

type PensionSetting = Pick<TaxReserveSettingInput, 'pensionSavings' | 'irpContribution'>;

/**
 * 금융소득이 2,000만 원을 넘을 때 더 낼 세금 (추정치). 소득세법 제62조 비교과세로 세액을 다시 구해
 * 금융소득이 없을 때의 결정세액(reserve.determinedTax)과 이미 원천징수된 세액을 뺀다. 식과 근거는 docs/api/tax-reserve.md
 * 고배당기업 배당도 종합과세한(분리과세를 신청하지 않은) 값이고, 신청했을 때는 highDividendOption에 따로 준다
 *
 * remainingMonths: 추가 세금을 나눠 모을 개월 수 (0이면 monthlyReserve null)
 */
export const calculateFinancialIncomeTax = (
  year: number,
  setting: PensionSetting,
  reserve: TaxReserveResult,
  income: FinancialIncomeInput,
  remainingMonths: number,
  tables: TaxTables = DEFAULT_TAX_TABLES,
): FinancialIncomeTax => {
  const rule = valueForYear(tables.incomeTaxRules, year);
  const { netTax, calculation } = comprehensiveTaxOf(rule, setting, reserve, income);
  const { incomeTax, localTax, totalAmount } = additionalTaxOf(rule, netTax);
  const mayTotal = new Decimal(reserve.mayPayment).plus(reserve.mayLocalPayment);
  const reserveAmount = max0(mayTotal.plus(totalAmount)).minus(max0(mayTotal));

  return {
    incomeTax,
    localTax,
    totalAmount,
    reserveAmount: toKrw(reserveAmount),
    remainingMonths,
    monthlyReserve:
      remainingMonths === 0 ? null : reserveAmount.div(remainingMonths).ceil().toFixed(0),
    calculation,
    highDividendOption: new Decimal(income.highDividendAmount).isZero()
      ? null
      : highDividendOptionOf(rule, setting, reserve, income, totalAmount),
  };
};

/**
 * 고배당기업 배당 전부를 분리과세로 신청했을 때의 추가 세금 (조세특례제한법 제104조의27).
 * 신청분은 종합소득에 합산하지 않으므로 2,000만 원 판정·배당가산·배당세액공제에서 빠지고, 구간 세율로 따로 과세한다
 */
const highDividendOptionOf = (
  rule: IncomeTaxRule,
  setting: PensionSetting,
  reserve: TaxReserveResult,
  income: FinancialIncomeInput,
  notAppliedAmount: string,
): HighDividendOption => {
  const { highDividendAmount } = income;
  const without = (amount: string): string =>
    toKrw(new Decimal(amount).minus(highDividendAmount));
  const remaining: FinancialIncomeInput = {
    ...income,
    domesticAmount: without(income.domesticAmount),
    domesticStockAmount: without(income.domesticStockAmount),
    highDividendAmount: '0',
  };
  const separateTax = progressiveTaxOf(HIGH_DIVIDEND_BRACKETS, new Decimal(highDividendAmount));
  const withheldTax = withholdingOf(highDividendAmount);
  const tax = additionalTaxOf(
    rule,
    comprehensiveTaxOf(rule, setting, reserve, remaining).netTax.plus(separateTax).minus(withheldTax),
  );
  const difference = new Decimal(tax.totalAmount).minus(notAppliedAmount);
  return {
    separateTax: toKrw(separateTax),
    withheldTax,
    remainingFinancialIncome: toKrw(
      new Decimal(remaining.domesticAmount).plus(remaining.foreignAmount),
    ),
    ...tax,
    difference: toKrw(difference),
    betterChoice: betterChoiceOf(difference),
  };
};

const betterChoiceOf = (difference: Decimal): HighDividendChoice => {
  if (difference.isZero()) {
    return HighDividendChoice.SAME;
  }
  return difference.isNegative() ? HighDividendChoice.APPLY : HighDividendChoice.NOT_APPLY;
};

/** 원천징수된 세액까지 뺀 추가 소득세(음수면 0)와 그 지방소득세 */
const additionalTaxOf = (
  rule: IncomeTaxRule,
  netTax: Decimal,
): { incomeTax: string; localTax: string; totalAmount: string } => {
  const incomeTax = toKrw(max0(netTax));
  const localTax = toKrw(new Decimal(incomeTax).times(rule.localTaxRate));
  return { incomeTax, localTax, totalAmount: toKrw(new Decimal(incomeTax).plus(localTax)) };
};

/**
 * 금융소득을 종합과세했을 때 사업소득만 있을 때보다 늘어나는 소득세(원천징수분을 뺀 값, 음수 가능)와 계산 근거.
 * 2,000만 원 이하면 원천징수로 끝나므로 0과 null
 */
const comprehensiveTaxOf = (
  rule: IncomeTaxRule,
  setting: PensionSetting,
  reserve: TaxReserveResult,
  { domesticAmount, foreignAmount, domesticStockAmount }: FinancialIncomeInput,
): { netTax: Decimal; calculation: FinancialIncomeTaxCalculation | null } => {
  const total = new Decimal(domesticAmount).plus(foreignAmount);
  if (total.lte(FINANCIAL_INCOME_THRESHOLD)) {
    return { netTax: new Decimal(0), calculation: null };
  }

  // 배당가산 (제17조 제3항). 2,000만 원은 가산하지 않는 소득부터 채우므로(시행령 제116조의2) 초과분에는 국내 개별주식 배당이 먼저 남는다
  const excess = total.minus(FINANCIAL_INCOME_THRESHOLD);
  const excessDomesticStock = Decimal.min(domesticStockAmount, excess);
  const grossUp = new Decimal(toKrw(excessDomesticStock.times(rule.dividendGrossUpRate)));

  // (가) 다른 소득에서 못 쓴 소득공제는 초과분에서 뺀다. 노란우산공제는 사업소득금액에서만 뺄 수 있다
  const businessIncome = max0(
    new Decimal(reserve.incomeAmount).minus(reserve.yellowUmbrellaDeduction),
  );
  const incomeDeductions = new Decimal(reserve.totalDeductions).minus(
    reserve.yellowUmbrellaDeduction,
  );
  const comprehensiveTaxBase = max0(
    businessIncome.plus(excess).plus(grossUp).minus(incomeDeductions),
  );
  const progressiveTax = progressiveTaxOf(rule.brackets, comprehensiveTaxBase);
  const comprehensiveTax = progressiveTax.plus(withholdingOf(FINANCIAL_INCOME_THRESHOLD));
  // (나)
  const separateTax = new Decimal(reserve.calculatedTax).plus(withholdingOf(total));

  const calculatedTax = Decimal.max(comprehensiveTax, separateTax);
  // 배당세액공제(제56조)는 가산액만큼이지만, 공제한 세액이 (나)보다 작아질 수 없다 (제15조 제2호)
  const dividendTaxCredit = Decimal.min(grossUp, calculatedTax.minus(separateTax));
  const taxAfterDividendCredit = calculatedTax.minus(dividendTaxCredit);

  // 세액공제는 14%로 계산한 부분을 뺀 산출세액 안에서만 쓴다 (제61조)
  const creditableTax = taxAfterDividendCredit.gt(separateTax)
    ? progressiveTax.minus(dividendTaxCredit)
    : new Decimal(reserve.calculatedTax);
  const totalIncome = new Decimal(reserve.incomeAmount).plus(total).plus(grossUp);
  const taxCredits = new Decimal(reserve.totalTaxCredits)
    .minus(reserve.pensionCredit)
    .plus(pensionCreditOf(rule, setting, totalIncome).credit);
  const appliedTaxCredits = Decimal.min(
    taxCredits,
    creditableTax.minus(reserve.startupReduction),
  );
  const taxAfterCredits = taxAfterDividendCredit
    .minus(reserve.startupReduction)
    .minus(appliedTaxCredits);

  // 외국납부세액공제 (제57조). 이월공제가 되는 공제라 마지막에 뺀다 (제60조). 한도 = 산출세액 × 국외원천소득 ÷ 종합소득금액
  const foreignTaxPaid = toKrw(
    new Decimal(foreignAmount).times(DIVIDEND_TAX_RATES[Currency.USD]),
  );
  const foreignTaxCreditLimit = toKrw(calculatedTax.times(foreignAmount).div(totalIncome));
  const foreignTaxCredit = Decimal.min(foreignTaxPaid, foreignTaxCreditLimit, taxAfterCredits);

  const determinedTax = taxAfterCredits
    .minus(foreignTaxCredit)
    .plus(reserve.noBookkeepingPenalty);
  const domesticWithheldTax = withholdingOf(domesticAmount);

  return {
    netTax: determinedTax.minus(reserve.determinedTax).minus(domesticWithheldTax),
    calculation: {
      excessAmount: toKrw(excess),
      excessDomesticStockAmount: toKrw(excessDomesticStock),
      grossUpRate: rule.dividendGrossUpRate,
      grossUpAmount: toKrw(grossUp),
      comprehensiveTaxBase: toKrw(comprehensiveTaxBase),
      comprehensiveTax: toKrw(comprehensiveTax),
      separateTax: toKrw(separateTax),
      method: comprehensiveTax.gt(separateTax)
        ? FinancialIncomeTaxMethod.COMPREHENSIVE
        : FinancialIncomeTaxMethod.SEPARATE,
      calculatedTax: toKrw(calculatedTax),
      dividendTaxCredit: toKrw(dividendTaxCredit),
      startupReduction: reserve.startupReduction,
      appliedTaxCredits: toKrw(appliedTaxCredits),
      foreignTaxPaid,
      foreignTaxCreditLimit,
      foreignTaxCredit: toKrw(foreignTaxCredit),
      noBookkeepingPenalty: reserve.noBookkeepingPenalty,
      determinedTax: toKrw(determinedTax),
      baseDeterminedTax: reserve.determinedTax,
      domesticWithheldTax,
    },
  };
};

const withholdingOf = (amount: Decimal.Value): string =>
  toKrw(new Decimal(amount).times(FINANCIAL_INCOME_WITHHOLDING_RATE));
