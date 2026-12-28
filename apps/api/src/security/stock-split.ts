import { Decimal } from 'decimal.js';
import { Currency, SHARE_PLACES, truncateRate } from '@app/common';

/**
 * 환산한 수량·단가를 저장·표시할 문자열로 만든다 (소수 6자리 반올림).
 * KRW는 정수면 정수 그대로, 분할로 소수가 생겼으면 자르지 않고 6자리
 */
export const formatShares = (
  value: Decimal.Value,
  currency: Currency,
): string => {
  const rounded = new Decimal(value).toDecimalPlaces(
    SHARE_PLACES,
    Decimal.ROUND_HALF_UP,
  );
  return currency === Currency.KRW && rounded.isInteger()
    ? rounded.toFixed(0)
    : truncateRate(rounded);
};
