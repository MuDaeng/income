import { Decimal } from 'decimal.js';
import { Currency, type Dividend, type StockSplit, truncateRate } from '@app/common';

/** 분할 하나의 적용일과 비율 (옛 ratioFrom주 → 새 ratioTo주) */
export type SplitRatio = Pick<
  StockSplit,
  'effectiveDate' | 'ratioFrom' | 'ratioTo'
>;

/** 저장·표시하는 환산 값의 소수 자릿수 (DECIMAL(20, 6)) */
const PLACES = 6;

/**
 * from 기준 수량을 to 기준 수량으로 환산한다 ('YYYY-MM-DD').
 * - from < to: from < effectiveDate <= to인 분할마다 × ratioTo / ratioFrom (적용일 당일은 분할 후 기준)
 * - to < from: to < effectiveDate <= from인 분할을 거꾸로 되돌린다
 * 사이에 분할이 없으면 값이 그대로다. 나누어떨어지지 않으면 반올림하지 않은 값(유효숫자 20자리)을 돌려주므로
 * 금액은 multiplyShares, 표시·저장은 formatShares로 만든다
 */
export const convertShares = (
  shares: Decimal.Value,
  splits: readonly SplitRatio[],
  from: string,
  to: string,
): Decimal => {
  const [start, end] = from <= to ? [from, to] : [to, from];
  let before = new Decimal(1);
  let after = new Decimal(1);
  for (const split of splits) {
    if (start < split.effectiveDate && split.effectiveDate <= end) {
      before = before.times(split.ratioFrom);
      after = after.times(split.ratioTo);
    }
  }
  const value = new Decimal(shares);
  if (before.eq(after)) {
    return value;
  }
  // 곱한 뒤 나눠야 나누어떨어지는 값에 오차가 생기지 않는다
  return from <= to
    ? value.times(after).dividedBy(before)
    : value.times(before).dividedBy(after);
};

/** from 기준 1주당 금액(단가·주당 배당금)을 to 기준으로 환산한다. 수량과 반대로 움직여 수량 × 단가가 그대로다 */
export const convertPerShare = (
  amount: Decimal.Value,
  splits: readonly SplitRatio[],
  from: string,
  to: string,
): Decimal => convertShares(amount, splits, to, from);

/**
 * 주당 배당금이 어느 날짜의 주식 수 기준인지: 배당락일(없는 예전 행은 배당 기준일).
 * 배당락일 = 분할 적용일이면 분할 후 기준이다. 그날 시세가 이미 분할 후 가격이고 배당락은 그 가격에서 빠지는 1주당 금액이라,
 * 배당금도 그날 거래되는 주식(분할 후) 1주 기준으로 본다. 보유 수량도 같은 날짜로 환산해 기준을 맞춘다
 */
export const dividendBasisDate = (
  dividend: Pick<Dividend, 'noticeDate' | 'exDividendDate'>,
): string => dividend.exDividendDate ?? dividend.noticeDate;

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
