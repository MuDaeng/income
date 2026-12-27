import type { Dividend } from '../security/dividend.entity.js';
import type { PurchaseDateBalance } from './purchase-date-balance.entity.js';

/**
 * 매수분 하나가 배당을 받을 권리가 있는지.
 * - 배당락일이 있으면: 매수일 < 배당락일 이고 (미매도 또는 매도일 >= 배당락일). 락일 당일 매수는 못 받고, 락일 당일 매도는 받는다
 * - 없으면(예전 행): 매수일 <= 기준일 이고 (미매도 또는 매도일 > 기준일)
 */
export const isEntitled = (
  p: Pick<PurchaseDateBalance, 'purchaseDate' | 'saleDate'>,
  dividend: Pick<Dividend, 'noticeDate' | 'exDividendDate'>,
): boolean => {
  const exDate = dividend.exDividendDate ?? null;
  return exDate
    ? p.purchaseDate < exDate && (p.saleDate === null || p.saleDate >= exDate)
    : p.purchaseDate <= dividend.noticeDate &&
        (p.saleDate === null || p.saleDate > dividend.noticeDate);
};
