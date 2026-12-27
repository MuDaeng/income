import {
  convertPerShare,
  convertShares,
  Currency,
  dividendBasisDate,
} from '@app/common';
import {
  formatShares,
  multiplyShares,
} from '../../src/security/stock-split.js';
import { splitOf } from './stock-split-providers.js';

describe('convertShares', () => {
  const split = [splitOf('2026-06-01')];

  it.each([
    ['분할 전날까지는 그대로', '2026-01-02', '2026-05-31', '10'],
    ['적용일 당일부터 분할 후 기준', '2026-01-02', '2026-06-01', '100'],
    ['적용일 당일 매수는 이미 분할 후 기준', '2026-06-01', '2026-12-01', '10'],
    ['과거 날짜로는 거꾸로 되돌린다', '2026-06-01', '2026-05-31', '1'],
    ['같은 날짜는 그대로', '2026-06-01', '2026-06-01', '10'],
  ])('%s', (_, from, to, expected) => {
    expect(convertShares('10.000000', split, from, to).toString()).toBe(expected);
  });

  it('병합·비정수 비율·분할 두 번을 이어서 적용한다', () => {
    const merge = [splitOf('2026-06-01', '10.000000', '1.000000')];
    expect(convertShares('15', merge, '2026-01-02', '2026-12-01').toString()).toBe('1.5');

    // 2주 → 3주, 그다음 10:1
    const twice = [splitOf('2026-06-01', '2.000000', '3.000000'), splitOf('2026-09-01')];
    expect(convertShares('5', twice, '2026-01-02', '2026-07-01').toString()).toBe('7.5');
    expect(convertShares('5', twice, '2026-01-02', '2026-09-01').toString()).toBe('75');
    expect(convertShares('75', twice, '2026-09-01', '2026-01-02').toString()).toBe('5');
  });
});

describe('원금 불변', () => {
  it.each([
    ['1.000000', '10.000000'],
    ['10.000000', '1.000000'],
    ['3.000000', '1.000000'],
    ['7.000000', '3.000000'],
    ['1.000000', '1.050000'],
  ])('%s → %s에서 환산 수량 × 환산 단가는 원래 금액과 같다', (from, to) => {
    const splits = [splitOf('2026-06-01', from, to)];
    const shares = convertShares('10', splits, '2026-01-02', '2026-12-01');
    const price = convertPerShare('1234.56', splits, '2026-01-02', '2026-12-01');
    expect(multiplyShares(shares, price).toString()).toBe('12345.6');
  });
});

describe('formatShares', () => {
  it('KRW는 정수면 정수, 소수가 생겼으면 6자리. USD는 항상 6자리. 나눗셈 오차는 반올림으로 없앤다', () => {
    expect(formatShares('10.000000', Currency.KRW)).toBe('10');
    expect(formatShares('1.5', Currency.KRW)).toBe('1.500000');
    expect(formatShares('9.9999999999999999999', Currency.KRW)).toBe('10');
    expect(formatShares('10', Currency.USD)).toBe('10.000000');
    expect(formatShares('6.6666666666', Currency.USD)).toBe('6.666667');
  });
});

describe('dividendBasisDate', () => {
  it('배당락일, 없으면 배당 기준일', () => {
    expect(dividendBasisDate({ noticeDate: '2026-06-02', exDividendDate: '2026-06-01' })).toBe('2026-06-01');
    expect(dividendBasisDate({ noticeDate: '2026-06-02', exDividendDate: null })).toBe('2026-06-02');
  });
});
