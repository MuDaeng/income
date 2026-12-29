import { tossTradeDate } from '../../src/balance/toss-trade-date.js';

describe('tossTradeDate', () => {
  it.each([
    ['2026-10-22', '2026-10-20'], // 목 → 화
    ['2026-10-19', '2026-10-15'], // 월 → 지난주 목
    ['2026-10-20', '2026-10-16'], // 화 → 지난주 금
    ['2026-10-18', '2026-10-14'], // 일 → 금 기준 2평일 전
    ['2026-01-02', '2025-12-31'], // 연 경계
  ])('거래일도 휴장일도 없으면 평일 2일 앞당긴다 (%s → %s)', (settlement, expected) => {
    expect(tossTradeDate(settlement, { tradingDays: [], holidays: new Set() })).toBe(expected);
  });

  it('거래일 목록이 결제일을 덮으면 휴장일을 건너뛴다', () => {
    // 10-16(금) 휴장
    const tradingDays = [
      '2026-10-08',
      '2026-10-12',
      '2026-10-13',
      '2026-10-14',
      '2026-10-15',
      '2026-10-19',
      '2026-10-20',
    ];
    expect(tossTradeDate('2026-10-20', { tradingDays, holidays: new Set() })).toBe('2026-10-15');
  });

  it('시세가 덮지 못하는 결제일은 저장된 휴장일을 건너뛴다', () => {
    // 2026-12-31(목)·2027-01-01(금) 휴장: 01-05(화) 결제 → 01-04(월) → 12-30(수)
    const holidays = new Set(['2026-12-31', '2027-01-01']);

    expect(tossTradeDate('2027-01-05', { tradingDays: [], holidays })).toBe('2026-12-30');
  });
});
