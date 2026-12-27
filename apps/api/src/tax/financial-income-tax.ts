import { Decimal } from 'decimal.js';
import { Currency, toKrw } from '@app/common';
import { DIVIDEND_TAX_RATES } from '../balance/dividend-tax.js';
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

/** 한 해의 금융소득 (세전, 원) */
export interface FinancialIncomeInput {
  /** 국내에서 14%가 원천징수된 것으로 보는 이자·배당 */
  domesticAmount: string;
  /** 현지에서 15%가 원천징수된 해외 배당 */
  foreignAmount: string;
}

/** 추가 세금의 계산 근거. 금액은 원 단위 정수 문자열 */
export interface FinancialIncomeTaxCalculation {
  excessAmount: string;
  comprehensiveTaxBase: string;
  comprehensiveTax: string;
  separateTax: string;
  method: FinancialIncomeTaxMethod;
  calculatedTax: string;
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
}

/**
 * 금융소득이 2,000만 원을 넘을 때 더 낼 세금 (추정치). 소득세법 제62조 비교과세로 세액을 다시 구해
 * 금융소득이 없을 때의 결정세액(reserve.determinedTax)과 이미 원천징수된 세액을 뺀다. 식과 근거는 docs/api/tax-reserve.md
 *
 * remainingMonths: 추가 세금을 나눠 모을 개월 수 (0이면 monthlyReserve null)
 */
export const calculateFinancialIncomeTax = (
  year: number,
  setting: Pick<TaxReserveSettingInput, 'pensionSavings' | 'irpContribution'>,
  reserve: TaxReserveResult,
  { domesticAmount, foreignAmount }: FinancialIncomeInput,
  remainingMonths: number,
  tables: TaxTables = DEFAULT_TAX_TABLES,
): FinancialIncomeTax => {
  const total = new Decimal(domesticAmount).plus(foreignAmount);
  if (total.lte(FINANCIAL_INCOME_THRESHOLD)) {
    return {
      incomeTax: '0',
      localTax: '0',
      totalAmount: '0',
      reserveAmount: '0',
      remainingMonths,
      monthlyReserve: remainingMonths === 0 ? null : '0',
      calculation: null,
    };
  }
  const rule = valueForYear(tables.incomeTaxRules, year);

  // (가) 다른 소득에서 못 쓴 소득공제는 초과분에서 뺀다. 노란우산공제는 사업소득금액에서만 뺄 수 있다
  const excess = total.minus(FINANCIAL_INCOME_THRESHOLD);
  const businessIncome = max0(
    new Decimal(reserve.incomeAmount).minus(reserve.yellowUmbrellaDeduction),
  );
  const incomeDeductions = new Decimal(reserve.totalDeductions).minus(
    reserve.yellowUmbrellaDeduction,
  );
  const comprehensiveTaxBase = max0(businessIncome.plus(excess).minus(incomeDeductions));
  const progressiveTax = progressiveTaxOf(rule, comprehensiveTaxBase);
  const comprehensiveTax = progressiveTax.plus(withholdingOf(FINANCIAL_INCOME_THRESHOLD));
  // (나)
  const separateTax = new Decimal(reserve.calculatedTax).plus(withholdingOf(total));

  const isComprehensive = comprehensiveTax.gt(separateTax);
  const calculatedTax = isComprehensive ? comprehensiveTax : separateTax;

  // 세액공제는 14%로 계산한 부분을 뺀 산출세액 안에서만 쓴다 (제61조)
  const creditableTax = isComprehensive ? progressiveTax : new Decimal(reserve.calculatedTax);
  const totalIncome = new Decimal(reserve.incomeAmount).plus(total);
  const taxCredits = new Decimal(reserve.totalTaxCredits)
    .minus(reserve.pensionCredit)
    .plus(pensionCreditOf(rule, setting, totalIncome).credit);
  const appliedTaxCredits = Decimal.min(
    taxCredits,
    creditableTax.minus(reserve.startupReduction),
  );
  const taxAfterCredits = calculatedTax
    .minus(reserve.startupReduction)
    .minus(appliedTaxCredits);

  // 외국납부세액공제 (제57조). 한도 = 산출세액 × 국외원천소득 ÷ 종합소득금액
  const foreignTaxPaid = toKrw(
    new Decimal(foreignAmount).times(DIVIDEND_TAX_RATES[Currency.USD]),
  );
  const foreignTaxCreditLimit = toKrw(calculatedTax.times(foreignAmount).div(totalIncome));
  const foreignTaxCredit = Decimal.min(foreignTaxPaid, foreignTaxCreditLimit, taxAfterCredits);

  const determinedTax = taxAfterCredits
    .minus(foreignTaxCredit)
    .plus(reserve.noBookkeepingPenalty);
  const domesticWithheldTax = withholdingOf(domesticAmount);
  const incomeTax = max0(
    determinedTax.minus(reserve.determinedTax).minus(domesticWithheldTax),
  );

  const localTax = toKrw(incomeTax.times(rule.localTaxRate));
  const totalAmount = incomeTax.plus(localTax);
  const mayTotal = new Decimal(reserve.mayPayment).plus(reserve.mayLocalPayment);
  const reserveAmount = max0(mayTotal.plus(totalAmount)).minus(max0(mayTotal));

  return {
    incomeTax: toKrw(incomeTax),
    localTax,
    totalAmount: toKrw(totalAmount),
    reserveAmount: toKrw(reserveAmount),
    remainingMonths,
    monthlyReserve:
      remainingMonths === 0 ? null : reserveAmount.div(remainingMonths).ceil().toFixed(0),
    calculation: {
      excessAmount: toKrw(excess),
      comprehensiveTaxBase: toKrw(comprehensiveTaxBase),
      comprehensiveTax: toKrw(comprehensiveTax),
      separateTax: toKrw(separateTax),
      method: isComprehensive
        ? FinancialIncomeTaxMethod.COMPREHENSIVE
        : FinancialIncomeTaxMethod.SEPARATE,
      calculatedTax: toKrw(calculatedTax),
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
