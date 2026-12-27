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

/** 배당·매도 대금 전액 재투자 기준 실제 수익 (원화 정수 문자열) */
export interface RealReturn {
  principalAmount: string;
  profit: string;
  returnRate: string | null;
}

/**
 * 배당·매도 대금 전액 재투자 기준 실제 수익. 배당은 받는 대로 다시 매수해 원금(base)과 평가금액에 이미 들어 있으므로
 * 재투자한 돈은 세금을 뗀 세후 배당금이므로 실제 원금은 세전/세후 표시와 관계없이 항상 세후 배당금(reinvested)으로 계산한다:
 * 실제 원금 = 원금 − 세후 배당금, 실제 수익금 = (평가금액 − 원금) + dividend (세전 표시는 세전 배당금, 세후 표시는 세후 배당금),
 * 실제 수익률 = 실제 수익금 / 실제 원금 (실제 원금이 0 이하면 null).
 * 매매손익(realized)도 판 돈으로 다시 샀다고 보고 원금에서 빼고 수익금에 더한다 (사고판 대금이 원금에 두 번 잡히지 않게).
 * 보유분이 없으면(base 0) 재투자한 원금을 알 수 없어 수익률은 null (손실만 남은 종목이 −100%로 보이지 않게)
 */
export const realReturn = (
  base: Decimal.Value,
  evaluation: Decimal.Value,
  dividend: Decimal.Value,
  reinvested: Decimal.Value = dividend,
  realized: Decimal.Value = 0,
): RealReturn => {
  const held = new Decimal(base);
  const principal = held.minus(realized).minus(reinvested);
  const profit = new Decimal(evaluation)
    .minus(base)
    .plus(realized)
    .plus(dividend);
  return {
    principalAmount: toKrw(principal),
    profit: toKrw(profit),
    returnRate:
      held.greaterThan(0) && principal.greaterThan(0)
        ? percentOf(profit, principal)
        : null,
  };
};

/** 원금 중 재투자한 세후 배당으로 채운 몫 (원화 정수, 비율은 %) */
export interface DividendFundedShares {
  cumulativeAfterTaxDividendAmount: string;
  cumulativePrincipalAmount: string;
  cumulativeDividendShare: string | null;
  cumulativePrincipalShare: string | null;
}

/**
 * 배당 전액 재투자 기준으로 원금을 세후 배당 누계(첫 매수일부터)와 실제 원금으로 나눈다.
 * 실제 원금 = 원금 − 세후 배당 누계, 각 비율 = 원금 대비 % (percentOf, 원금이 0이면 null). 두 비율은 각각 버림
 */
export const dividendFundedShares = (
  purchase: Decimal.Value,
  cumulativeAfterTaxDividend: Decimal.Value,
): DividendFundedShares => {
  const principal = new Decimal(purchase).minus(cumulativeAfterTaxDividend);
  return {
    cumulativeAfterTaxDividendAmount: toKrw(cumulativeAfterTaxDividend),
    cumulativePrincipalAmount: toKrw(principal),
    cumulativeDividendShare: percentOf(cumulativeAfterTaxDividend, purchase),
    cumulativePrincipalShare: percentOf(principal, purchase),
  };
};
