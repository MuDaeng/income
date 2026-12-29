import { type TradingCalendar, tradingDayBefore } from '@app/common';

/** Toss settlementDate(결제일)는 체결일보다 이만큼 거래일 늦다 */
const TOSS_SETTLEMENT_LAG_DAYS = 2;

/**
 * Toss 거래 한 건의 체결일(매수일·매도일) 'YYYY-MM-DD'.
 * Toss의 settlementDate는 실제 체결일보다 2거래일 늦으므로 settlementDate에서 2거래일 앞당긴다.
 * 국내 거래일(korea)의 시세가 그 날짜를 덮지 못하면 주말과 저장된 휴장일을 건너뛰어 계산한다.
 */
export function tossTradeDate(
  settlementDate: string,
  korea: TradingCalendar,
): string {
  return tradingDayBefore(settlementDate, TOSS_SETTLEMENT_LAG_DAYS, korea);
}
