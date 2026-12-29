import { krwExDividendDate } from '../../src/security/ex-dividend-date.js';
import type { TradingCalendar } from '../../src/security/trading-day.js';

const withoutHolidays = (tradingDays: string[]): TradingCalendar => ({
  tradingDays,
  holidays: new Set(),
});

/** [from, to]의 평일 중 holidays를 뺀 날 */
const tradingDays = (from: string, to: string, holidays: string[] = []): string[] => {
  const days: string[] = [];
  for (
    let date = new Date(`${from}T00:00:00Z`);
    date <= new Date(`${to}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    const iso = date.toISOString().slice(0, 10);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6 && !holidays.includes(iso)) {
      days.push(iso);
    }
  }
  return days;
};

describe('krwExDividendDate', () => {
  it('기준일이 거래일이면 그 직전 거래일', () => {
    // 2025-06-30(월) → 06-27(금)
    expect(krwExDividendDate('2025-06-30', withoutHolidays(tradingDays('2025-06-01', '2025-07-31')))).toBe(
      '2025-06-27',
    );
    // 2025-03-26(수) → 03-25(화)
    expect(krwExDividendDate('2025-03-26', withoutHolidays(tradingDays('2025-03-01', '2025-04-30')))).toBe(
      '2025-03-25',
    );
  });

  it('기준일이 휴장일(연말)이면 그 이전 마지막 거래일의 직전 거래일', () => {
    // 2024-12-31(화) 휴장, 12-25 휴장 → 마지막 거래일 12-30(월) → 배당락일 12-27(금)
    const days = tradingDays('2024-12-01', '2025-01-10', ['2024-12-25', '2024-12-31', '2025-01-01']);
    expect(krwExDividendDate('2024-12-31', withoutHolidays(days))).toBe('2024-12-27');
  });

  it('직전 거래일이 연휴면 연휴를 건너뛴다', () => {
    // 2025-10-10(금) 기준일, 10-03·10-06~10-09 휴장 → 10-02(목)
    const days = tradingDays('2025-09-15', '2025-10-31', [
      '2025-10-03',
      '2025-10-06',
      '2025-10-07',
      '2025-10-08',
      '2025-10-09',
    ]);
    expect(krwExDividendDate('2025-10-10', withoutHolidays(days))).toBe('2025-10-02');
  });

  it('거래일 목록이 기준일을 덮지 못하면(미래·수집 전) 주말만 건너뛰는 평일 계산', () => {
    // 목록이 기준일 전에 끝남: 2026-12-31(목) → 12-30(수)
    expect(krwExDividendDate('2026-12-31', withoutHolidays(tradingDays('2026-11-01', '2026-11-30')))).toBe(
      '2026-12-30',
    );
    // 목록 없음, 기준일 월요일 → 직전 금요일
    expect(krwExDividendDate('2025-06-30', withoutHolidays([]))).toBe('2025-06-27');
    // 기준일 일요일 → 마지막 평일 금요일 → 그 전 목요일
    expect(krwExDividendDate('2025-06-29', withoutHolidays([]))).toBe('2025-06-26');
    // 목록이 기준일 바로 앞(7일 이내)부터 시작 → 목록을 믿지 않음
    expect(krwExDividendDate('2025-06-30', withoutHolidays(tradingDays('2025-06-27', '2025-07-31')))).toBe(
      '2025-06-27',
    );
  });

  it.each([
    ['12-31 휴장', '2026-12-31', '2026-12-29'],
    ['1-1 기준일', '2027-01-01', '2026-12-29'],
    ['연휴 뒤 첫 거래일(월·화 휴장)', '2027-02-10', '2027-02-05'],
    ['휴장일이 끼지 않음', '2027-01-29', '2027-01-28'],
  ])('시세가 아직 없는 기준일은 저장된 휴장일을 건너뛴다: %s', (_, recordDate, expected) => {
    const calendar = {
      tradingDays: tradingDays('2026-11-02', '2026-12-24'),
      holidays: new Set(['2026-12-25', '2026-12-31', '2027-01-01', '2027-02-08', '2027-02-09']),
    };
    expect(krwExDividendDate(recordDate, calendar)).toBe(expected);
  });
});
