import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  addYears,
  formatIsoDate,
  fromYmd,
  isWeekend,
  krwPriceDate,
  lastDayOfMonth,
  lastIndexOnOrBefore,
  monthCount,
  monthsBetween,
  normalizeIsoDate,
  todayUtc,
  usdPriceDate,
  nextMonthFirst,
  todayIn,
  todayInSeoul,
  toYmd,
} from '../../src/base/iso-date.js';

describe('iso-date', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('UTC 날짜로 더하고 뺀다 (월·연 경계, 윤년)', () => {
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addYears('2026-11-28', -2)).toBe('2024-11-28');
    expect(formatIsoDate(new Date('2026-11-28T23:59:59Z'))).toBe('2026-11-28');
  });

  it('다음 달 1일, 주말 여부', () => {
    expect(nextMonthFirst('2026-12-15')).toBe('2027-01-01');
    expect(isWeekend('2026-11-28')).toBe(true);
    expect(isWeekend('2026-11-30')).toBe(false);
  });

  it('YYYYMMDD ↔ YYYY-MM-DD', () => {
    expect(toYmd('2026-11-28')).toBe('20261128');
    expect(fromYmd('20261128')).toBe('2026-11-28');
  });

  it('시간대별 오늘, 국내 시세 날짜(15:30 기준)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 한국 2026-11-29 00:30 = 미국 동부 2026-11-28 10:30
    vi.setSystemTime(new Date('2026-11-28T15:30:00Z'));
    expect(todayInSeoul()).toBe('2026-11-29');
    expect(todayIn('America/New_York')).toBe('2026-11-28');

    expect(krwPriceDate(new Date('2026-11-27T06:29:00Z'))).toBe('2026-11-26');
    expect(krwPriceDate(new Date('2026-11-27T06:30:00Z'))).toBe('2026-11-27');
  });
});

describe('usdPriceDate', () => {
  it.each([
    // 서머타임 아님: 미국 동부 = UTC − 5
    ['미국 동부 16:29(한국 06:29)는 그쪽 어제', '2026-11-27T21:29:00Z', '2026-11-26'],
    ['미국 동부 16:30(한국 06:30)은 그쪽 오늘', '2026-11-27T21:30:00Z', '2026-11-27'],
    ['한국 11-28 10:00(미국 동부 11-27 20:00)', '2026-11-28T01:00:00Z', '2026-11-27'],
    // 서머타임: 미국 동부 = UTC − 4
    ['서머타임 미국 동부 16:30(한국 05:30)', '2026-07-14T20:30:00Z', '2026-07-14'],
    ['서머타임 미국 동부 16:29', '2026-07-14T20:29:00Z', '2026-07-13'],
  ])('%s', (_, now, expected) => {
    expect(usdPriceDate(new Date(now))).toBe(expected);
  });
});

describe('normalizeIsoDate', () => {
  it.each([
    ['20241231', '2024-12-31'],
    ['2024/12/31', '2024-12-31'],
    ['2024-12-31', '2024-12-31'],
    [' 20241231 ', '2024-12-31'],
    ['', null],
    [undefined, null],
    ['2024-1-1', null],
    ['abcdefgh', null],
  ])('%s → %s', (input, expected) => {
    expect(normalizeIsoDate(input)).toBe(expected);
  });
});

describe('lastIndexOnOrBefore', () => {
  const dates = ['2024-01-02', '2024-01-05', '2024-01-09'];

  it.each([
    ['2024-01-01', -1],
    ['2024-01-02', 0],
    ['2024-01-06', 1],
    ['2024-01-09', 2],
    ['2024-12-31', 2],
  ])('%s → %i', (date, expected) => {
    expect(lastIndexOnOrBefore(dates, date)).toBe(expected);
  });

  it('빈 목록이면 -1', () => {
    expect(lastIndexOnOrBefore([], '2024-01-01')).toBe(-1);
  });

  it('dateOf로 객체 목록도 찾는다', () => {
    const rows = dates.map((date) => ({ date }));
    expect(lastIndexOnOrBefore(rows, '2024-01-08', (row) => row.date)).toBe(1);
  });
});

describe('lastDayOfMonth', () => {
  it.each([
    ['2024-02-10', '2024-02-29'],
    ['2023-02-01', '2023-02-28'],
    ['2024-12-31', '2024-12-31'],
    ['2024-04-01', '2024-04-30'],
  ])('%s → %s', (date, expected) => {
    expect(lastDayOfMonth(date)).toBe(expected);
  });
});

describe('monthCount / monthsBetween', () => {
  it('같은 달이면 1개월', () => {
    expect(monthCount('2024-05', '2024-05')).toBe(1);
    expect(monthsBetween('2024-05', '2024-05')).toEqual(['2024-05']);
  });

  it('연 경계를 넘는다', () => {
    expect(monthCount('2024-11', '2025-02')).toBe(4);
    expect(monthsBetween('2024-11', '2025-02')).toEqual([
      '2024-11',
      '2024-12',
      '2025-01',
      '2025-02',
    ]);
  });

  it('from이 to보다 뒤면 빈 목록', () => {
    expect(monthsBetween('2025-01', '2024-12')).toEqual([]);
  });
});

describe('todayUtc', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('UTC 날짜를 준다 (한국 시간으로는 이미 다음 날이어도)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T20:00:00Z'));
    expect(todayUtc()).toBe('2026-12-01');
  });
});
