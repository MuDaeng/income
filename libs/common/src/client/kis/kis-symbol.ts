import { SecurityMarket } from '../../security/security-market.enum.js';
import type { KisOverseasExchange } from './kis.types.js';

/** 미국 시장 → KIS 해외주식 거래소 코드. 그 밖의 시장(US_ETC·null)은 조회하지 않는다 */
const KIS_EXCHANGE: Partial<Record<SecurityMarket, KisOverseasExchange>> = {
  [SecurityMarket.NASDAQ]: 'NAS',
  [SecurityMarket.NYSE]: 'NYS',
  [SecurityMarket.AMEX]: 'AMS',
};

/** Security.market → KIS 해외주식 거래소 코드(EXCD). 지원하지 않는 시장이나 null이면 undefined */
export const toKisOverseasExchange = (
  market: SecurityMarket | null,
): KisOverseasExchange | undefined => (market ? KIS_EXCHANGE[market] : undefined);

/** Toss 티커 → KIS 해외 티커. 클래스주의 점을 슬래시로 ('BRK.B' → 'BRK/B') */
export const toKisOverseasSymbol = (symbol: string): string =>
  symbol.replaceAll('.', '/');

/** KIS 해외 티커 → Toss 티커 (toKisOverseasSymbol의 반대, 'BRK/B' → 'BRK.B') */
export const fromKisOverseasSymbol = (symbol: string): string =>
  symbol.replaceAll('/', '.');

/**
 * KIS 해외 주문체결내역의 거래소 코드(ovrs_excg_cd) → Security.market.
 * 시세 API의 EXCD(NAS·NYS·AMS)와 표기가 다르다. 미국 외·모르는 코드는 undefined
 */
const ORDER_EXCHANGE_MARKET: Partial<Record<string, SecurityMarket>> = {
  NASD: SecurityMarket.NASDAQ,
  NYSE: SecurityMarket.NYSE,
  AMEX: SecurityMarket.AMEX,
};

export const fromKisOrderExchange = (
  exchange: string | null | undefined,
): SecurityMarket | undefined =>
  exchange ? ORDER_EXCHANGE_MARKET[exchange] : undefined;
