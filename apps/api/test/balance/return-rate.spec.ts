import { dividendFundedShares, realReturn } from '../../src/balance/return-rate.js';

describe('realReturn', () => {
  it('원금 108,000 = 실제 원금 100,000 + 재투자한 배당 8,000: 실제 수익금 (108,000 − 108,000) + 8,000, 실제 수익률 +8%', () => {
    expect(realReturn('108000', '108000', '8000')).toEqual({
      principalAmount: '100000',
      profit: '8000',
      returnRate: '8.00',
    });
  });

  it('손실이면 실제 수익금·수익률이 음수', () => {
    expect(realReturn('108000', '90000', '8000')).toEqual({
      principalAmount: '100000',
      profit: '-10000',
      returnRate: '-10.00',
    });
  });

  it('실제 원금이 0 이하면 수익률 null', () => {
    expect(realReturn('5000', '6000', '5000')).toEqual({
      principalAmount: '0',
      profit: '6000',
      returnRate: null,
    });
    expect(realReturn('0', '0', '1000').returnRate).toBeNull();
  });

  it('매매손익은 원금에서 빼고 수익금에 더한다: 100,000을 130,000에 팔아 다시 산 경우 원금 100,000·수익금 30,000', () => {
    expect(realReturn('130000', '130000', '0', '0', '30000')).toEqual({
      principalAmount: '100000',
      profit: '30000',
      returnRate: '30.00',
    });
  });

  it('보유분이 없으면 수익률 null (손실만 남아도 −100%가 아님)', () => {
    expect(realReturn('0', '0', '0', '0', '-10000')).toEqual({
      principalAmount: '10000',
      profit: '-10000',
      returnRate: null,
    });
  });

  it('실제 원금은 세전 배당금을 넘겨도 재투자한 세후 배당금으로 뺀다', () => {
    expect(realReturn('108000', '108000', '8000', '6800')).toEqual({
      principalAmount: '101200',
      profit: '8000',
      returnRate: '7.90',
    });
  });
});

describe('dividendFundedShares', () => {
  it('원금 = 세후 배당 누계 + 실제 원금, 각각 원금 대비 %', () => {
    expect(dividendFundedShares('108000', '8000')).toEqual({
      cumulativeAfterTaxDividendAmount: '8000',
      cumulativePrincipalAmount: '100000',
      cumulativeDividendShare: '7.40',
      cumulativePrincipalShare: '92.59',
    });
  });

  it('원금이 0이면 비율 null', () => {
    expect(dividendFundedShares('0', '1000')).toEqual({
      cumulativeAfterTaxDividendAmount: '1000',
      cumulativePrincipalAmount: '-1000',
      cumulativeDividendShare: null,
      cumulativePrincipalShare: null,
    });
  });
});
