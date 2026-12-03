import { reinvestedReturn } from '../../src/balance/return-rate.js';

describe('reinvestedReturn', () => {
  it('원금 100,000 + 세후 배당 8,000 전액 재투자: 매입 108,000에서 배당을 빼 원금 대비 +8%', () => {
    expect(reinvestedReturn('108000', '108000', '8000')).toEqual({
      principalAmount: '100000',
      reinvestedDividendAmount: '8000',
      evaluationAmount: '108000',
      profit: '8000',
      returnRate: '8.00',
    });
  });

  it('손실이면 수익금·수익률이 음수', () => {
    expect(reinvestedReturn('108000', '90000', '8000')).toMatchObject({
      profit: '-10000',
      returnRate: '-10.00',
    });
  });

  it('순투입 원금이 0 이하면 수익률 null', () => {
    expect(reinvestedReturn('5000', '6000', '5000')).toMatchObject({
      principalAmount: '0',
      profit: '6000',
      returnRate: null,
    });
  });
});
