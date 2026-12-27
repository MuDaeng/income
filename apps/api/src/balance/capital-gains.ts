import { Decimal } from 'decimal.js';
import type { PurchaseDateBalance } from '@app/common';
import type { SplitRatio } from '../security/stock-split.js';
import { purchaseCost, quantityOn } from './purchase-basis.js';

/** 양도소득 기본공제 (소득세법 제103조, 연 250만원) */
export const CAPITAL_GAINS_DEDUCTION = '2500000';

/** 해외주식 양도소득세율: 양도소득세 20% + 지방소득세 2% */
export const CAPITAL_GAINS_TAX_RATE = '0.22';

/** 매도 행 하나와, 선입선출로 배정된 취득분(매수 행과 그 원금 중 배정된 몫, 종목 통화) */
export interface FifoSale {
  sale: PurchaseDateBalance;
  acquisitions: { purchase: PurchaseDateBalance; cost: Decimal }[];
}

/** 비교용으로 수량을 맞추는 날짜. 모든 행을 같은 날짜로 환산하기만 하면 되므로 실제 날짜일 필요가 없다 */
const COMMON_BASIS_DATE = '9999-12-31';

const byPurchase = (a: PurchaseDateBalance, b: PurchaseDateBalance): number =>
  a.purchaseDate.localeCompare(b.purchaseDate) || a.sequence - b.sequence;

/**
 * 한 계좌·한 종목의 매수분(매도분 포함)에서 매도마다 취득분을 선입선출로 다시 배정한다. 매도일 순으로 돌려준다.
 *
 * 저장된 행은 앱의 매도 처리(직접 고른 매수분 또는 LIFO)대로 짝지어져 있어, 행을 모두 '매수'로 보고
 * saleDate가 있는 행을 '매도'로 따로 본다. 행마다 매수가 매도보다 먼저이므로 어느 날짜에도 매도가 매수보다 많지 않고,
 * 먼저 산 매수분부터 배정하면 매도일 뒤에 산 매수분이 배정되는 일도 없다.
 * 출고 행도 매수분을 소비하므로 함께 돌려준다 (손익에서 빼는 것은 부르는 쪽).
 */
export const matchFifo = (
  purchases: PurchaseDateBalance[],
  splits: readonly SplitRatio[],
): FifoSale[] => {
  const lots = [...purchases].sort(byPurchase).map((purchase) => {
    const quantity = quantityOn(purchase, splits, COMMON_BASIS_DATE);
    return { purchase, quantity, remaining: quantity };
  });
  const sales = purchases
    .filter((purchase) => purchase.saleDate !== null)
    .sort((a, b) => a.saleDate!.localeCompare(b.saleDate!) || byPurchase(a, b));

  let index = 0;
  return sales.map((sale) => {
    const acquisitions: FifoSale['acquisitions'] = [];
    let left = quantityOn(sale, splits, COMMON_BASIS_DATE);
    while (left.gt(0) && index < lots.length) {
      const lot = lots[index];
      const taken = Decimal.min(left, lot.remaining);
      if (taken.gt(0)) {
        acquisitions.push({
          purchase: lot.purchase,
          cost: purchaseCost(lot.purchase).times(taken).dividedBy(lot.quantity),
        });
      }
      left = left.minus(taken);
      lot.remaining = lot.remaining.minus(taken);
      if (lot.remaining.lte(0)) {
        index += 1;
      }
    }
    return { sale, acquisitions };
  });
};

/** 연간 양도차익(원)에서 기본공제, 과세표준, 추정 세액(원 미만 버림). 손실이면 모두 0 */
export const capitalGainsTax = (
  gain: Decimal.Value,
): { deduction: string; taxBase: string; estimatedTax: string } => {
  const positive = Decimal.max(gain, 0);
  const deduction = Decimal.min(positive, CAPITAL_GAINS_DEDUCTION);
  const taxBase = positive.minus(deduction);
  return {
    deduction: deduction.toFixed(0),
    taxBase: taxBase.toFixed(0),
    estimatedTax: taxBase
      .times(CAPITAL_GAINS_TAX_RATE)
      .toDecimalPlaces(0, Decimal.ROUND_DOWN)
      .toFixed(0),
  };
};
