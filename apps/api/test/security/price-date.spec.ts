import { describe, expect, it } from 'vitest';
import { Currency } from '@app/common';
import {
  krwPriceDate,
  priceLookupDate,
  usdPriceDate,
} from '../../src/security/price-date.js';

describe('krwPriceDate', () => {
  it('한국 시간 15:30 전이면 어제, 15:30부터 오늘', () => {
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

describe('priceLookupDate', () => {
  // 2026-11-27 15:29 / 15:30 KST
  const beforeClose = new Date('2026-11-27T06:29:00Z');
  const afterClose = new Date('2026-11-27T06:30:00Z');

  it('USD는 하루 전 날짜(미국 거래일)', () => {
    expect(priceLookupDate(Currency.USD, '2026-11-27', beforeClose)).toBe('2026-11-26');
  });

  it('KRW는 장 마감 전이면 전날, 마감 후면 그날을 넘지 않는다', () => {
    expect(priceLookupDate(Currency.KRW, '2026-11-27', beforeClose)).toBe('2026-11-26');
    expect(priceLookupDate(Currency.KRW, '2026-11-27', afterClose)).toBe('2026-11-27');
    expect(priceLookupDate(Currency.KRW, '2026-10-31', beforeClose)).toBe('2026-10-31');
  });
});
