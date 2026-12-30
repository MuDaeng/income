import { Decimal } from 'decimal.js';
import { mergeSamePaymentDate } from '../../src/security/dividend-cycle.js';

describe('mergeSamePaymentDate', () => {
  const payment = (paymentDate: string, noticeDate: string, perShare: string) => ({
    paymentDate,
    noticeDate,
    perShare: new Decimal(perShare),
  });

  it('지급일이 같은 배당은 금액을 더해 한 회차로, 기준일은 마지막 것으로 합친다', () => {
    const merged = mergeSamePaymentDate([
      payment('2026-01-15', '2026-01-02', '0.1'),
      payment('2026-04-21', '2025-11-25', '0.2'),
      payment('2026-04-21', '2025-12-30', '0.3'),
    ]);

    expect(merged.map(({ perShare, ...dates }) => ({ ...dates, perShare: perShare.toString() }))).toEqual([
      { paymentDate: '2026-01-15', noticeDate: '2026-01-02', perShare: '0.1' },
      { paymentDate: '2026-04-21', noticeDate: '2025-12-30', perShare: '0.5' },
    ]);
  });
});
