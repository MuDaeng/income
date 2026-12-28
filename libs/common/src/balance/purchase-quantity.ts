import type { Decimal } from 'decimal.js';
import { convertShares, type SplitRatio } from '../security/split-conversion.js';
import type { PurchaseDateBalance } from './purchase-date-balance.entity.js';

/** 저장된 수량·단가가 기준으로 하는 날짜 */
export const basisDateOf = (
  purchase: Pick<PurchaseDateBalance, 'purchaseDate' | 'basisDate'>,
): string => purchase.basisDate ?? purchase.purchaseDate;

/** 매수분의 date 기준 수량 (보유 여부는 보지 않는다) */
export const quantityOn = (
  purchase: Pick<PurchaseDateBalance, 'purchaseDate' | 'basisDate' | 'amount'>,
  splits: readonly SplitRatio[],
  date: string,
): Decimal =>
  convertShares(purchase.amount, splits, basisDateOf(purchase), date);
