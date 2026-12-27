import { Decimal } from 'decimal.js';
import { Currency, truncateRate } from '@app/common';

/** 저장·표시하는 환산 값의 소수 자릿수 (DECIMAL(20, 6)) */
const PLACES = 6;

/**
 * 환산 값으로 계산한 금액을 정리한다. factors(환산한 수량·단가) 중 소수 6자리를 넘는 값이 있으면 나눗셈 오차
 * (9999.99999…)로 버림 결과가 1 작아지지 않게 6자리로 반올림한다. 분할이 없으면 6자리를 넘지 않아 그대로다
 */
export const settle = (value: Decimal, ...factors: Decimal[]): Decimal =>
  factors.some((factor) => factor.decimalPlaces() > PLACES)
    ? value.toDecimalPlaces(PLACES, Decimal.ROUND_HALF_UP)
    : value;

/** 환산한 수량 × 1주당 금액 */
export const multiplyShares = (
  shares: Decimal,
  perShare: Decimal.Value,
): Decimal => {
  const price = new Decimal(perShare);
  return settle(shares.times(price), shares, price);
};

/**
 * 환산한 수량·단가를 저장·표시할 문자열로 만든다 (소수 6자리 반올림).
 * KRW는 정수면 정수 그대로, 분할로 소수가 생겼으면 자르지 않고 6자리
 */
export const formatShares = (
  value: Decimal.Value,
  currency: Currency,
): string => {
  const rounded = new Decimal(value).toDecimalPlaces(
    PLACES,
    Decimal.ROUND_HALF_UP,
  );
  return currency === Currency.KRW && rounded.isInteger()
    ? rounded.toFixed(0)
    : truncateRate(rounded);
};
