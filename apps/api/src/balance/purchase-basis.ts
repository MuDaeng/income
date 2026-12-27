import { Decimal } from 'decimal.js';
import {
  Currency,
  type PurchaseDateBalance,
  truncateByCurrency,
  truncateRate,
} from '@app/common';
import {
  convertPerShare,
  convertShares,
  formatShares,
  type SplitRatio,
} from '../security/stock-split.js';
import { sumDecimals } from './money.js';

/** 매수분의 저장 수량·단가와 그 기준 날짜 */
type PurchaseBasis = Pick<
  PurchaseDateBalance,
  'purchaseDate' | 'basisDate' | 'amount' | 'price'
>;

/** 저장된 수량·단가가 기준으로 하는 날짜 */
export const basisDateOf = (
  purchase: Pick<PurchaseBasis, 'purchaseDate' | 'basisDate'>,
): string => purchase.basisDate ?? purchase.purchaseDate;

/** 매수분의 date 기준 수량 (보유 여부는 보지 않는다) */
export const quantityOn = (
  purchase: Omit<PurchaseBasis, 'price'>,
  splits: readonly SplitRatio[],
  date: string,
): Decimal =>
  convertShares(purchase.amount, splits, basisDateOf(purchase), date);

/** 매수분의 date 기준 단가 */
export const priceOn = (
  purchase: Omit<PurchaseBasis, 'amount'>,
  splits: readonly SplitRatio[],
  date: string,
): Decimal =>
  convertPerShare(purchase.price, splits, basisDateOf(purchase), date);

/** 매수분들의 date 기준 수량 합 */
export const totalQuantityOn = (
  purchases: Omit<PurchaseBasis, 'price'>[],
  splits: readonly SplitRatio[],
  date: string,
): Decimal =>
  sumDecimals(purchases.map((purchase) => quantityOn(purchase, splits, date)));

/**
 * 매수분의 원금(종목 통화) = 저장 수량 × 저장 단가. 분할이 있어도 바뀌지 않는다.
 * 매도일 기준으로 다시 나타낸 행(basisDate가 있는 행)은 수량·단가가 6자리로 반올림돼 있어
 * (1000원 10주 → 333.333333원 30주) 그 오차가 닿는 자리를 반올림해 원래 원금(10000)을 돌려준다
 */
export const purchaseCost = (
  purchase: Pick<PurchaseBasis, 'basisDate' | 'amount' | 'price'>,
): Decimal => {
  const amount = new Decimal(purchase.amount);
  const cost = amount.times(purchase.price);
  if (!purchase.basisDate) {
    return cost;
  }
  // 오차는 (수량 + 단가) × 0.0000005 이하
  const digits = amount.plus(purchase.price).trunc().toFixed(0).length;
  return cost.toDecimalPlaces(Math.max(0, 6 - digits), Decimal.ROUND_HALF_UP);
};

/**
 * 매수분을 date(매도일) 기준으로 다시 나타낸다: 기준일과 date 사이에 분할이 있으면 수량·단가를 환산하고
 * basisDate를 date로 바꾼다. 없으면 아무것도 바꾸지 않는다 (basisDate는 null 그대로)
 */
export const restatePurchase = (
  purchase: PurchaseBasis,
  splits: readonly SplitRatio[],
  date: string,
  currency: Currency,
): void => {
  const amount = quantityOn(purchase, splits, date);
  if (amount.eq(purchase.amount)) {
    return;
  }
  const price = priceOn(purchase, splits, date);
  purchase.amount = formatShares(amount, currency);
  purchase.price = formatShares(price, currency);
  purchase.basisDate = date;
};

/**
 * 입력 매도 수량의 자릿수를 맞춘다. 보통은 종목 통화로 버리고(KRW 정수),
 * 분할로 KRW 보유 수량에 소수가 생겼으면 그 수량을 모두 팔 수 있게 6자리까지 받는다
 */
export const truncateSaleAmount = (
  amount: Decimal.Value,
  purchases: Pick<PurchaseBasis, 'amount'>[],
  currency: Currency,
): Decimal =>
  new Decimal(
    purchases.every((purchase) => new Decimal(purchase.amount).isInteger())
      ? truncateByCurrency(amount, currency)
      : truncateRate(amount),
  );

/**
 * 매도 수량과 보유 수량을 비교할 때 허용하는 차이. 다시 나타낸 행마다 수량이 6자리로 반올림돼 있어
 * 전량 매도가 거절되거나 0.000001주가 남지 않게 한다. 분할이 끼지 않았으면 0
 */
export const saleTolerance = (
  purchases: Pick<PurchaseBasis, 'basisDate'>[],
): Decimal =>
  new Decimal('0.000001').times(
    purchases.filter((purchase) => purchase.basisDate).length,
  );
