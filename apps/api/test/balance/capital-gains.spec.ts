import type { PurchaseDateBalance } from '@app/common';
import { capitalGainsTax, matchFifo } from '../../src/balance/capital-gains.js';
import { splitOf } from '../security/stock-split-providers.js';

const row = (
  purchaseDate: string,
  amount: string,
  price: string,
  saleDate: string | null = null,
  values: Partial<PurchaseDateBalance> = {},
) =>
  ({ purchaseDate, sequence: 1, amount, price, saleDate, basisDate: null, ...values }) as PurchaseDateBalance;

/** 매도마다 [매도일, [매수일, 배정된 원금][]] */
const matched = (...args: Parameters<typeof matchFifo>) =>
  matchFifo(...args).map(({ sale, acquisitions }) => [
    sale.saleDate,
    acquisitions.map(({ purchase, cost }) => [purchase.purchaseDate, cost.toString()]),
  ]);

describe('matchFifo', () => {
  it('앱이 나중 매수분을 판 것으로 저장했어도 먼저 산 매수분부터 배정한다', () => {
    expect(
      matched([row('2026-03-02', '10', '200', '2026-04-01'), row('2026-01-02', '10', '100')], []),
    ).toEqual([['2026-04-01', [['2026-01-02', '1000']]]]);
  });

  it('매도 하나가 여러 매수분에 걸치면 나누고, 다음 매도는 남은 수량부터 이어서 배정한다', () => {
    expect(
      matched(
        [
          row('2026-01-02', '3', '100', '2026-05-01'),
          row('2026-02-02', '4', '200', '2026-04-01'),
          row('2026-03-02', '3', '300'),
        ],
        [],
      ),
    ).toEqual([
      ['2026-04-01', [['2026-01-02', '300'], ['2026-02-02', '200']]],
      ['2026-05-01', [['2026-02-02', '600']]],
    ]);
  });

  it('당일 매수매도는 그날 산 것까지 배정하고, 출고도 매수분을 소비한다', () => {
    expect(
      matched(
        [
          row('2026-01-02', '1', '100', '2026-02-02', { saleKind: 'TRANSFER_OUT' as never }),
          row('2026-03-02', '1', '300', '2026-03-02'),
        ],
        [],
      ),
    ).toEqual([
      ['2026-02-02', [['2026-01-02', '100']]],
      ['2026-03-02', [['2026-03-02', '300']]],
    ]);
  });

  it('분할이 끼면 같은 기준 수량으로 맞춰 배정하고 원금은 그대로다', () => {
    // 1:10 분할. 분할 전 10주(= 100주) 1,000달러 중 30주를 팔았다 (매도 행은 매도일 기준으로 저장)
    expect(
      matched(
        [
          row('2026-01-02', '10', '100'),
          row('2026-07-01', '30', '12', '2026-08-03'),
        ],
        [splitOf('2026-06-01')],
      ),
    ).toEqual([['2026-08-03', [['2026-01-02', '300']]]]);
  });
});

describe('capitalGainsTax', () => {
  it.each([
    ['손실이면 모두 0', '-1000', '0', '0', '0'],
    ['공제 이하면 과세표준 0', '2500000', '2500000', '0', '0'],
    ['공제를 넘는 금액의 22%, 원 미만 버림', '10000001', '2500000', '7500001', '1650000'],
  ])('%s', (_, gain, deduction, taxBase, estimatedTax) => {
    expect(capitalGainsTax(gain)).toEqual({ deduction, taxBase, estimatedTax });
  });
});
