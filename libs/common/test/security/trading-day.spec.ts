import {
  type TradingCalendar,
  tradingDayBefore,
  usdSettlementDate,
} from '../../src/security/trading-day.js';

const calendar = (
  tradingDays: string[],
  holidays: string[] = [],
): TradingCalendar => ({ tradingDays, holidays: new Set(holidays) });
const NO_DATA = calendar([]);

// 2024-12-31(화) 휴장, 12-25(수) 휴장
const tradingDays = [
  '2024-12-16',
  '2024-12-17',
  '2024-12-18',
  '2024-12-19',
  '2024-12-20',
  '2024-12-23',
  '2024-12-24',
  '2024-12-26',
  '2024-12-27',
  '2024-12-30',
  '2025-01-02',
];

describe('usdSettlementDate', () => {
  it.each([
    ['평일 이틀 뒤', '2026-12-28', '2026-12-30'],
    ['주말은 건너뜀', '2026-12-31', '2027-01-04'],
    ['T+1 시행(2024-05-28) 전 체결은 평일 사흘 뒤', '2024-05-24', '2024-05-29'],
    ['시행일 체결부터 이틀 뒤', '2024-05-28', '2024-05-30'],
  ])('시세와 휴장일이 없으면 주말만 건너뛴다: %s', (_, tradeDate, expected) => {
    expect(usdSettlementDate(tradeDate, NO_DATA, NO_DATA)).toBe(expected);
  });

  it('현지 결제일은 미국 휴장일을, 국내 결제일은 국내 휴장일을 건너뛴다', () => {
    const us = calendar([], ['2027-01-01', '2027-01-18']);
    const korea = calendar([], ['2027-01-01', '2027-02-08']);
    // 금 01-15 → (월 01-18 미국 휴장) 화 01-19 → 수 01-20
    expect(usdSettlementDate('2027-01-15', us, korea)).toBe('2027-01-20');
    // 목 02-04 → 금 02-05 → (월 02-08 국내 휴장) 화 02-09
    expect(usdSettlementDate('2027-02-04', us, korea)).toBe('2027-02-09');
    // 수 12-30 → 목 12-31 → (금 01-01 휴장) 월 01-04
    expect(usdSettlementDate('2026-12-30', us, korea)).toBe('2027-01-04');
  });

  it.each([
    ['2026년 앞날', '2026-12-29', '2026-12-31', calendar([], ['2026-12-31', '2027-01-01'])],
    // 증권사 공지: 2025년 귀속 마지막 매매일은 12-29(월), 국내 결제일 12-31(수)
    ['2025년 시세 있음', '2025-12-29', '2025-12-31', calendar(['2025-12-26', '2025-12-29', '2025-12-30', '2026-01-02'])],
    // 12-31이 일요일이면 12-29(금)이 폐장일
    ['2023년 12-29 폐장', '2023-12-26', '2023-12-29', calendar(['2023-12-26', '2023-12-27', '2023-12-28', '2024-01-02'])],
  ])('연말 폐장일은 주식시장만 쉬므로 결제일이 된다: %s', (_, tradeDate, expected, korea) => {
    expect(usdSettlementDate(tradeDate, NO_DATA, korea)).toBe(expected);
  });

  it('지난 날짜는 시세가 있는 날을 거래일로 보고, 시세가 끝난 뒤는 휴장일로 이어서 센다', () => {
    // 2025-07-04(금) 미국 휴장: 07-03 → 07-07 → 07-08
    const us = calendar(['2025-07-02', '2025-07-03', '2025-07-07', '2025-07-08']);
    expect(usdSettlementDate('2025-07-03', us, NO_DATA)).toBe('2025-07-08');

    const recent = calendar(['2027-01-14', '2027-01-15'], ['2027-01-18']);
    expect(usdSettlementDate('2027-01-15', recent, NO_DATA)).toBe('2027-01-20');
  });
});

describe('tradingDayBefore', () => {
  it('마지막 거래일에서 count거래일 앞 (휴장일 건너뜀)', () => {
    expect(tradingDayBefore('2024-12-31', 1, calendar(tradingDays))).toBe('2024-12-27');
    expect(tradingDayBefore('2024-12-31', 2, calendar(tradingDays))).toBe('2024-12-26');
    expect(tradingDayBefore('2024-12-27', 2, calendar(tradingDays))).toBe('2024-12-24');
  });

  it('count 0이면 날짜 이전(포함) 마지막 거래일', () => {
    expect(tradingDayBefore('2024-12-31', 0, calendar(tradingDays))).toBe('2024-12-30');
  });

  it('목록이 날짜를 덮지 못하면 평일로 계산한다', () => {
    // 미래 날짜 (목록 끝 이후)
    expect(tradingDayBefore('2025-01-06', 2, calendar(tradingDays))).toBe('2025-01-02');
    // 목록 시작이 7일 이상 앞이 아님
    expect(tradingDayBefore('2024-12-18', 2, calendar(tradingDays))).toBe('2024-12-16');
    expect(tradingDayBefore('2024-12-18', 2, NO_DATA)).toBe('2024-12-16');
  });

  it('평일 계산은 주말 날짜를 직전 금요일로 보고 거슬러 간다', () => {
    // 2024-12-29(일) → 금 12-27 → 2평일 전 12-25
    expect(tradingDayBefore('2024-12-29', 2, NO_DATA)).toBe('2024-12-25');
  });

  it('시세가 없는 날짜는 저장된 휴장일을 건너뛰고, 시세가 덮는 날짜는 시세만 본다', () => {
    const holidays = ['2027-02-08', '2027-02-09'];
    // 수 02-10 → (화·월 휴장) 금 02-05
    expect(tradingDayBefore('2027-02-10', 1, calendar([], holidays))).toBe('2027-02-05');
    expect(tradingDayBefore('2027-02-09', 0, calendar([], holidays))).toBe('2027-02-05');
    expect(tradingDayBefore('2024-12-27', 1, calendar(tradingDays, ['2024-12-26']))).toBe('2024-12-26');
  });
});
