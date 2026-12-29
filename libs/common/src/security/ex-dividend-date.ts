import { type TradingCalendar, tradingDayBefore } from './trading-day.js';

/**
 * 국내 배당락일. 국내는 T+2 결제라 기준일(record date)에 주주명부에 오르려면 결제일 기준 2영업일 전까지 사야 하고,
 * 배당락일은 기준일 이전(포함) 마지막 거래일의 직전 거래일이다.
 * 예: 기준일 2024-12-31(휴장) → 마지막 거래일 12-30 → 배당락일 12-27.
 *
 * 거래일을 정하는 규칙(지난 날짜는 시세, 앞날은 휴장일)은 tradingDayBefore
 */
export const krwExDividendDate = (
  recordDate: string,
  calendar: TradingCalendar,
): string => tradingDayBefore(recordDate, 1, calendar);
