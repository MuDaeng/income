import { Decimal } from 'decimal.js';
import { toKrw } from '@app/common';

/** 수익률(%) = (평가 − 매입) / 매입 × 100, 소수 2자리 버림. 매입이 0이면 '0.00' */
export const returnRate = (
  purchase: Decimal.Value,
  evaluation: Decimal.Value,
): string => {
  const cost = new Decimal(purchase);
  if (cost.isZero()) {
    return '0.00';
  }
  return new Decimal(evaluation)
    .minus(cost)
    .dividedBy(cost)
    .times(100)
    .toDecimalPlaces(2, Decimal.ROUND_DOWN)
    .toFixed(2);
};

/** 비율(%) = part / whole × 100, 소수 2자리 버림. whole이 0이면 null (배당률·YOC 등) */
export const percentOf = (
  part: Decimal.Value,
  whole: Decimal.Value,
): string | null => {
  const base = new Decimal(whole);
  if (base.isZero()) {
    return null;
  }
  return new Decimal(part)
    .dividedBy(base)
    .times(100)
    .toDecimalPlaces(2, Decimal.ROUND_DOWN)
    .toFixed(2);
};

/** 배당 전액 재투자 기준 수익 (재투자한 배당은 원금이 아님) */
export interface ReinvestedReturn {
  principalAmount: string;
  reinvestedDividendAmount: string;
  evaluationAmount: string;
  profit: string;
  returnRate: string | null;
}

/**
 * 배당을 받는 대로 전액 재투자했다고 보고 계산한 수익 (원화 정수).
 * 재투자 매수분이 이미 매입금액(base)과 평가금액에 들어 있으므로
 * 순투입 원금 = base − 세후 배당, 수익 = 평가 − 원금 (= 평가 + 세후 배당 − base), 수익률 = 수익 / 원금.
 * 원금이 0 이하면 수익률 null
 */
export const reinvestedReturn = (
  base: Decimal.Value,
  evaluation: Decimal.Value,
  afterTaxDividend: Decimal.Value,
): ReinvestedReturn => {
  const principal = new Decimal(base).minus(afterTaxDividend);
  const profit = new Decimal(evaluation).minus(principal);
  return {
    principalAmount: toKrw(principal),
    reinvestedDividendAmount: toKrw(afterTaxDividend),
    evaluationAmount: toKrw(evaluation),
    profit: toKrw(profit),
    returnRate: principal.greaterThan(0) ? percentOf(profit, principal) : null,
  };
};
