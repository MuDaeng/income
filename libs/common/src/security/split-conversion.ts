import { Decimal } from 'decimal.js';
import type { Dividend } from './dividend.entity.js';
import type { StockSplit } from './stock-split.entity.js';

/** 분할 하나의 적용일과 비율 (옛 ratioFrom주 → 새 ratioTo주) */
export type SplitRatio = Pick<
  StockSplit,
  'effectiveDate' | 'ratioFrom' | 'ratioTo'
>;

/**
 * from 기준 수량을 to 기준 수량으로 환산한다 ('YYYY-MM-DD').
 * - from < to: from < effectiveDate <= to인 분할마다 × ratioTo / ratioFrom (적용일 당일은 분할 후 기준)
 * - to < from: to < effectiveDate <= from인 분할을 거꾸로 되돌린다
 * 사이에 분할이 없으면 값이 그대로다. 나누어떨어지지 않으면 반올림하지 않은 값(유효숫자 20자리)을 돌려주므로
 * 금액·표시용 값은 반올림해서 만든다 (api의 multiplyShares·formatShares)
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
