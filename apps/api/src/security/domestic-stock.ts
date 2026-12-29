import { Currency, type Security, SecurityType } from '@app/common';

/**
 * 국내 법인의 개별주식인지. 종목 유형은 Toss 종목 목록의 securityType을 그대로 저장한 값이라
 * ETF·ETN·리츠·인프라펀드·외국 법인 주식(FOREIGN_STOCK)·예탁증서는 STOCK이 아니다.
 * 이 배당만 배당가산과 고배당기업 분리과세 대상이다 (docs/api/tax-reserve.md)
 */
export const isDomesticStock = ({ type, currency }: Pick<Security, 'type' | 'currency'>): boolean =>
  currency === Currency.KRW && type === SecurityType.STOCK;
