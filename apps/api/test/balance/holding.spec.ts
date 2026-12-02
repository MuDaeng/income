import type { PurchaseDateBalance } from '@app/common';
import { isHeldOn } from '../../src/balance/holding.js';

const purchase = (purchaseDate: string, saleDate: string | null) =>
  ({ purchaseDate, saleDate }) as Pick<PurchaseDateBalance, 'purchaseDate' | 'saleDate'>;

describe('isHeldOn', () => {
  it.each([
    ['매수일 당일은 보유', purchase('2024-05-10', null), '2024-05-10', true],
    ['매수 전이면 미보유', purchase('2024-05-10', null), '2024-05-09', false],
    ['매도 전날까지 보유', purchase('2024-05-10', '2024-06-01'), '2024-05-31', true],
    ['매도일 당일은 미보유', purchase('2024-05-10', '2024-06-01'), '2024-06-01', false],
    ['매도 후 미보유', purchase('2024-05-10', '2024-06-01'), '2024-07-01', false],
  ])('%s', (_, row, date, expected) => {
    expect(isHeldOn(row, date)).toBe(expected);
  });
});
