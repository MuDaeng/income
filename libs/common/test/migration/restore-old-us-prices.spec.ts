import type { QueryRunner } from 'typeorm';
import {
  adjustedSplits,
  RestoreOldUsPrices1798592400000,
} from '../../src/migration/1798592400000-restore-old-us-prices.js';

const split = (effectiveDate: string, ratioFrom: string, ratioTo: string) => ({ id: 'US1', effectiveDate, ratioFrom, ratioTo });
const prices = (before: string, after: string, storedOn = '2026-11-08') => [
  { id: 'US1', date: '2024-12-26', closingPrice: '1', storedOn },
  { id: 'US1', date: '2024-12-27', closingPrice: before, storedOn },
  { id: 'US1', date: '2024-12-30', closingPrice: after, storedOn: '2026-12-28' },
];

describe('adjustedSplits', () => {
  const nvdl = split('2026-06-26', '1', '3');

  it('경계일 앞뒤 종가가 분할 비율만큼 벌어진 종목의 분할을 고른다', () => {
    expect(adjustedSplits([nvdl], prices('23.12', '69.63'))).toEqual([nvdl]);
  });

  it('여러 번 분할했으면 비율의 곱으로 비교한다', () => {
    const splits = [split('2025-05-01', '10', '1'), split('2026-03-02', '20', '1')];
    expect(adjustedSplits(splits, prices('800', '4.2'))).toEqual(splits);
  });

  it.each([
    ['비율이 벌어지지 않음 (시세에 반영하지 않은 회사 분리)', [split('2026-02-10', '1', '1.276')], prices('228.49', '226.51')],
    ['시세를 저장한 뒤에 시행된 분할', [split('2026-11-20', '1', '3')], prices('23.12', '23.5')],
    ['이미 원주가로 받은 시세', [nvdl], prices('69.1', '69.63', '2026-12-28')],
    ['비교할 경계일 뒤 시세가 없음', [nvdl], prices('23.12', '69.63').slice(0, 2)],
  ])('고르지 않는다: %s', (_, splits, rows) => {
    expect(adjustedSplits(splits, rows)).toEqual([]);
  });

  it('저장한 날까지 시행된 분할만 되돌린다', () => {
    expect(adjustedSplits([nvdl, split('2026-12-01', '1', '2')], prices('23.12', '69.63'))).toEqual([nvdl]);
  });
});

describe('RestoreOldUsPrices', () => {
  it('미국 종목 분할이 없으면(빈 DB) 시세를 읽거나 바꾸지 않는다', async () => {
    const query = vi.fn().mockResolvedValue([]);
    await new RestoreOldUsPrices1798592400000().up({ query } as unknown as QueryRunner);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('되돌리기는 거절한다', async () => {
    await expect(new RestoreOldUsPrices1798592400000().down()).rejects.toThrow('되돌릴 수 없습니다');
  });
});
