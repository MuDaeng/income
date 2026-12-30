import { Decimal } from 'decimal.js';
import type { MigrationInterface, QueryRunner } from 'typeorm';
import { groupBy } from '../base/collection.js';

/** us-daily-prices-backfill이 원주가로 다시 받은 첫 거래일. 이 전의 시세는 요금제 한도(2년) 밖이라 다시 받지 못했다 */
const FIRST_RELOADED_DATE = '2024-12-30';
/** 원주가로 받기 시작한 날. 이 전에 저장한 시세만 분할 반영 가격이다 */
const UNADJUSTED_SINCE = '2026-12-28';

type SplitRow = { id: string; effectiveDate: string; ratioFrom: string; ratioTo: string };
type PriceRow = { id: string; date: string; closingPrice: string; storedOn: string };

/**
 * FIRST_RELOADED_DATE 전의 미국 시세를 원주가로 되돌린다 (분할 반영 가격 × ratioTo ÷ ratioFrom). 이미 고친 시세에 다시 곱하지 않게 한 번만 도는
 * migration에 둔다. 저장한 날까지 시행된 분할만 반영돼 있어 그 분할만 되돌린다.
 * Massive가 분할로 주지만 시세에는 반영하지 않은 것(회사 분리 등)도 있어, FIRST_RELOADED_DATE 앞뒤 종가의 비율이
 * 1보다 분할 비율에 가까운 종목만 고친다
 */
export class RestoreOldUsPrices1798592400000 implements MigrationInterface {
  name = 'RestoreOldUsPrices1798592400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const splits = (await queryRunner.query(
      "SELECT t.id, DATE_FORMAT(t.effectiveDate, '%Y-%m-%d') effectiveDate, t.ratioFrom, t.ratioTo FROM stock_split t JOIN security s ON s.id = t.id WHERE s.currency = 'USD' AND t.effectiveDate < ? ORDER BY t.id, t.effectiveDate",
      [UNADJUSTED_SINCE],
    )) as SplitRow[];
    if (splits.length === 0) {
      return;
    }
    const prices = (await queryRunner.query(
      "SELECT id, DATE_FORMAT(date, '%Y-%m-%d') date, closingPrice, DATE_FORMAT(updatedAt, '%Y-%m-%d') storedOn FROM daily_security WHERE id IN (?) AND date BETWEEN '2024-12-16' AND '2025-01-10' ORDER BY id, date",
      [[...new Set(splits.map(({ id }) => id))]],
    )) as PriceRow[];

    for (const { id, effectiveDate, ratioFrom, ratioTo } of adjustedSplits(splits, prices)) {
      // updatedAt을 그대로 둬야 분할이 여러 번인 종목의 다음 UPDATE도 저장한 날을 볼 수 있다
      await queryRunner.query(
        `UPDATE daily_security SET ${['openingPrice', 'closingPrice', 'highestPrice', 'lowestPrice']
          .map((column) => `${column} = TRUNCATE(${column} * ? / ?, 6)`)
          .join(', ')}, updatedAt = updatedAt WHERE id = ? AND date < LEAST(?, ?) AND updatedAt >= ? AND updatedAt < ?`,
        [
          ...Array.from({ length: 4 }, () => [ratioTo, ratioFrom]).flat(),
          id,
          effectiveDate,
          FIRST_RELOADED_DATE,
          effectiveDate,
          UNADJUSTED_SINCE,
        ],
      );
    }
  }

  down(): Promise<void> {
    return Promise.reject(new Error('원주가로 되돌린 시세는 다시 분할 반영 가격으로 되돌릴 수 없습니다.'));
  }
}

/** 시세에 반영돼 있어 되돌려야 하는 분할 */
export const adjustedSplits = (splits: SplitRow[], prices: PriceRow[]): SplitRow[] => {
  const pricesById = groupBy(prices, ({ id }) => id);
  return [...groupBy(splits, ({ id }) => id)].flatMap(([id, rows]) => {
    const own = pricesById.get(id) ?? [];
    const before = own.findLast(({ date }) => date < FIRST_RELOADED_DATE);
    const after = own.find(({ date }) => date >= FIRST_RELOADED_DATE);
    if (!before || !after || before.storedOn >= UNADJUSTED_SINCE || !Number(before.closingPrice)) {
      return [];
    }
    const applied = rows.filter(({ effectiveDate }) => effectiveDate <= before.storedOn);
    const expected = applied
      .filter(({ effectiveDate }) => effectiveDate > after.date)
      .reduce((product, { ratioFrom, ratioTo }) => product.times(ratioTo).div(ratioFrom), new Decimal(1));
    const jump = Math.log(Number(after.closingPrice) / Number(before.closingPrice));
    return Math.abs(jump - Math.log(expected.toNumber())) <= Math.abs(jump) ? applied : [];
  });
};
