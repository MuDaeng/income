import { describe, expect, it } from 'vitest';
import {
  fromKisOrderExchange,
  fromKisOverseasSymbol,
  toKisOverseasExchange,
  toKisOverseasSymbol,
} from '../../../src/client/kis/kis-symbol.js';
import { SecurityMarket } from '../../../src/security/security-market.enum.js';

describe('toKisOverseasExchange', () => {
  it('미국 시장을 KIS 거래소 코드로', () => {
    expect(toKisOverseasExchange(SecurityMarket.NASDAQ)).toBe('NAS');
    expect(toKisOverseasExchange(SecurityMarket.NYSE)).toBe('NYS');
    expect(toKisOverseasExchange(SecurityMarket.AMEX)).toBe('AMS');
  });

  it('그 밖의 시장이나 null이면 undefined', () => {
    expect(toKisOverseasExchange(SecurityMarket.KOSPI)).toBeUndefined();
    expect(toKisOverseasExchange(null)).toBeUndefined();
  });
});

describe('toKisOverseasSymbol', () => {
  it('클래스주의 점을 슬래시로', () => {
    expect(toKisOverseasSymbol('BRK.B')).toBe('BRK/B');
    expect(toKisOverseasSymbol('AAPL')).toBe('AAPL');
  });
});

describe('fromKisOverseasSymbol', () => {
  it('슬래시를 점으로 (toKisOverseasSymbol의 반대)', () => {
    expect(fromKisOverseasSymbol('BRK/B')).toBe('BRK.B');
    expect(fromKisOverseasSymbol('AAPL')).toBe('AAPL');
  });
});

describe('fromKisOrderExchange', () => {
  it('주문체결 거래소 코드를 시장으로', () => {
    expect(fromKisOrderExchange('NASD')).toBe(SecurityMarket.NASDAQ);
    expect(fromKisOrderExchange('NYSE')).toBe(SecurityMarket.NYSE);
    expect(fromKisOrderExchange('AMEX')).toBe(SecurityMarket.AMEX);
  });

  it('미국 외·모르는 코드나 null이면 undefined', () => {
    expect(fromKisOrderExchange('SEHK')).toBeUndefined();
    expect(fromKisOrderExchange('KRX')).toBeUndefined();
    expect(fromKisOrderExchange(null)).toBeUndefined();
  });
});
