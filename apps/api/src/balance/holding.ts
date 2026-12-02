import type { PurchaseDateBalance } from '@app/common';

/**
 * 매수 행이 date('YYYY-MM-DD') 기준 보유 중인지: date까지 샀고(매수일 <= date) 그날 아직 팔지 않았다
 * (미매도 또는 매도일 > date). 매도일 당일에는 보유로 보지 않는다
 */
export const isHeldOn = (
  purchase: Pick<PurchaseDateBalance, 'purchaseDate' | 'saleDate'>,
  date: string,
): boolean =>
  purchase.purchaseDate <= date &&
  (purchase.saleDate === null || purchase.saleDate > date);
