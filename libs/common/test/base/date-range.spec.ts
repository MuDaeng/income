import { describe, expect, it } from 'vitest';
import {
  DATE_RANGE_ERROR,
  dateRangeFilter,
  isIsoDate,
  isOrderedDateRange,
  isYearMonth,
} from '../../src/base/date-range.js';

describe('isOrderedDateRange', () => {
  it('둘 다 있으면 from <= to일 때만 true', () => {
    expect(isOrderedDateRange({ from: '2026-01-01', to: '2026-01-01' })).toBe(true);
    expect(isOrderedDateRange({ from: '2026-01-01', to: '2026-12-31' })).toBe(true);
    expect(isOrderedDateRange({ from: '2026-02-01', to: '2026-01-31' })).toBe(false);
  });

  it('한쪽이라도 없으면 true (생략 = 범위 제한 없음)', () => {
    expect(isOrderedDateRange({})).toBe(true);
    expect(isOrderedDateRange({ from: '2026-02-01' })).toBe(true);
    expect(isOrderedDateRange({ to: '2026-01-31' })).toBe(true);
  });

  it('형식이 틀리면 순서 검사를 건너뛴다 (형식 오류는 필드 검증이 낸다)', () => {
    expect(isOrderedDateRange({ from: '20260201', to: '2026-01-31' })).toBe(true);
  });

  it('오류는 from 필드에 붙는다', () => {
    expect(DATE_RANGE_ERROR.path).toEqual(['from']);
  });
});

describe('isIsoDate', () => {
  it.each([
    ['2024-12-31', true],
    ['20241231', false],
    ['2024-1-1', false],
    ['', false],
    [null, false],
    [20241231, false],
  ])('%s → %s', (value, expected) => {
    expect(isIsoDate(value)).toBe(expected);
  });
});

describe('isYearMonth', () => {
  it("'YYYY-MM'이고 월이 01~12일 때만 true", () => {
    expect(isYearMonth('2026-01')).toBe(true);
    expect(isYearMonth('2026-12')).toBe(true);
    expect(isYearMonth('2026-00')).toBe(false);
    expect(isYearMonth('2026-13')).toBe(false);
    expect(isYearMonth('2026-1')).toBe(false);
    expect(isYearMonth('2026-01-01')).toBe(false);
    expect(isYearMonth(202601)).toBe(false);
    expect(isYearMonth(undefined)).toBe(false);
  });
});

describe('dateRangeFilter', () => {
  it('둘 다 있으면 Between', () => {
    const filter = dateRangeFilter('2024-01-01', '2024-12-31');
    expect(filter?.type).toBe('between');
    expect(filter?.value).toEqual(['2024-01-01', '2024-12-31']);
  });

  it('from만 있으면 이상, to만 있으면 이하', () => {
    expect(dateRangeFilter('2024-01-01', null)?.type).toBe('moreThanOrEqual');
    expect(dateRangeFilter(undefined, '2024-12-31')?.type).toBe('lessThanOrEqual');
  });

  it('둘 다 없으면 null', () => {
    expect(dateRangeFilter(null, undefined)).toBeNull();
  });
});
