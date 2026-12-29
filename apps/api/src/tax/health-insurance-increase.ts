import { Decimal } from 'decimal.js';
import { HealthInsuranceType, toKrw } from '@app/common';
import { max0 } from './tax-reserve-calculator.js';
import {
  HEALTH_EMPLOYEE_DEDUCTION,
  HEALTH_FINANCIAL_INCOME_THRESHOLD,
  HEALTH_INSURANCE_RULES,
  type HealthInsuranceRule,
  tableYearFor,
  valueForYear,
} from './tax-tables.js';

/** 금융소득 때문에 늘어나는 1년 건강보험료 (추정치). 금액은 원 단위 정수 문자열 */
export interface HealthInsuranceIncrease {
  type: HealthInsuranceType;
  threshold: string;
  exceedsThreshold: boolean;
  /** 보험료에 반영되는 금융소득: threshold를 넘으면 전액, 아니면 0 */
  countedFinancialIncome: string;
  healthInsurance: string;
  longTermCare: string;
  totalAmount: string;
  /** 계산에 쓴 요율의 연도 */
  rateYear: number;
  healthRate: string;
  longTermCareRatio: string;
  /** 반영 기간 'YYYY-MM' (둘 다 포함) */
  appliedFrom: string;
  appliedTo: string;
}

/**
 * year의 금융소득이 있을 때와 없을 때의 1년 보험료 차이. 그해 소득은 다음 해 11월부터 1년 동안 반영되므로
 * 다음 해 요율을 쓴다 (없으면 가장 최근 연도). 식과 확정되지 않은 가정은 docs/api/tax-reserve.md
 *
 * businessIncome: 사업소득금액, financialIncome: 금융소득 합계 (세전, 해외·고배당 배당 포함)
 */
export const calculateHealthInsuranceIncrease = (
  year: number,
  type: HealthInsuranceType,
  businessIncome: string,
  financialIncome: string,
): HealthInsuranceIncrease => {
  const rule = valueForYear(HEALTH_INSURANCE_RULES, year + 1);
  const exceedsThreshold = new Decimal(financialIncome).gt(HEALTH_FINANCIAL_INCOME_THRESHOLD);
  const countedFinancialIncome = exceedsThreshold ? toKrw(financialIncome) : '0';

  const without = monthlyPremiumOf(rule, type, new Decimal(businessIncome));
  const including = monthlyPremiumOf(
    rule,
    type,
    new Decimal(businessIncome).plus(countedFinancialIncome),
  );
  const healthInsurance = including.health.minus(without.health).times(12);
  const longTermCare = including.longTermCare.minus(without.longTermCare).times(12);

  return {
    type,
    threshold: HEALTH_FINANCIAL_INCOME_THRESHOLD,
    exceedsThreshold,
    countedFinancialIncome,
    healthInsurance: toKrw(healthInsurance),
    longTermCare: toKrw(longTermCare),
    totalAmount: toKrw(healthInsurance.plus(longTermCare)),
    rateYear: tableYearFor(HEALTH_INSURANCE_RULES, year + 1),
    healthRate: rule.healthRate,
    longTermCareRatio: rule.longTermCareRatio,
    appliedFrom: `${year + 1}-11`,
    appliedTo: `${year + 2}-10`,
  };
};

/** 연 소득에 매기는 월 건강보험료와 장기요양보험료 (원 미만 버림) */
const monthlyPremiumOf = (
  rule: HealthInsuranceRule,
  type: HealthInsuranceType,
  yearlyIncome: Decimal,
): { health: Decimal; longTermCare: Decimal } => {
  const regional = type === HealthInsuranceType.REGIONAL;
  const chargeable = regional
    ? yearlyIncome
    : max0(yearlyIncome.minus(HEALTH_EMPLOYEE_DEDUCTION));
  const health = new Decimal(
    toKrw(
      Decimal.min(
        Decimal.max(
          chargeable.times(rule.healthRate).div(12),
          regional ? rule.regionalMonthlyMinimum : 0,
        ),
        rule.monthlyLimit,
      ),
    ),
  );
  return { health, longTermCare: new Decimal(toKrw(health.times(rule.longTermCareRatio))) };
};
