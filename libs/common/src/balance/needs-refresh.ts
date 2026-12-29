import { addYears } from '../base/iso-date.js';
import type { PurchaseDateBalance } from './purchase-date-balance.entity.js';

/** 전량 매도 후에도 온라인 갱신을 계속하는 기간 (락일 뒤 매도분의 미지급 배당 공시·지급을 놓치지 않도록) */
export const REFRESH_AFTER_SALE_YEARS = 1;

/**
 * 종목을 원천에서 갱신해야 하는지. 미매도 매수분이 있거나, 전량 매도했어도 마지막 매도일이
 * 오늘 − REFRESH_AFTER_SALE_YEARS 이후(당일 포함)면 true
 */
export const needsRefresh = (
  purchases: Pick<PurchaseDateBalance, 'saleDate'>[],
  today: string,
): boolean => {
  const since = addYears(today, -REFRESH_AFTER_SALE_YEARS);
  return purchases.some((p) => p.saleDate === null || p.saleDate >= since);
};
