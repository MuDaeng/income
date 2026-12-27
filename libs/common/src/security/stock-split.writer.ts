import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import { StockSplitSource } from './stock-split-source.enum.js';
import { StockSplit } from './stock-split.entity.js';

export type StockSplitRow = Pick<
  StockSplit,
  'id' | 'effectiveDate' | 'ratioFrom' | 'ratioTo'
>;

/** 외부 API에서 받은 분할 저장 (batch의 UsStockSplitFetcher, api의 StockSplitFetcher) */
@Injectable()
export class StockSplitWriter {
  private readonly logger = new Logger(StockSplitWriter.name);

  constructor(
    @InjectRepository(StockSplit)
    private readonly stockSplitRepository: Repository<StockSplit>,
  ) {}

  /**
   * 받은 분할을 (id, effectiveDate)로 upsert하고 저장한 행 수를 돌려준다.
   * - 관리자가 직접 넣은 날짜(MANUAL)는 덮어쓰지 않는다
   * - 같은 source의 예정(today 이후, 당일 포함) 분할 중 이번에 없는 행은 지운다. 분할일이 미뤄지면 옛 날짜와
   *   새 날짜가 모두 남아 두 번 적용되기 때문이다. 지난 분할은 원천의 제공 기간이 지나면 사라지므로 지우지 않는다
   * scope.securityId를 주면 그 종목 안에서만 비교한다
   */
  async saveCollected(
    source: StockSplitSource.KIS | StockSplitSource.MASSIVE,
    rows: StockSplitRow[],
    scope: { today: string; securityId?: string },
  ): Promise<number> {
    const id = scope.securityId ? { id: scope.securityId } : {};
    const select = { id: true, effectiveDate: true } as const;
    const manual = await this.stockSplitRepository.find({
      select,
      where: { ...id, source: StockSplitSource.MANUAL },
    });
    const upcoming = await this.stockSplitRepository.find({
      select,
      where: { ...id, source, effectiveDate: MoreThanOrEqual(scope.today) },
    });

    const collected = this.uniqueByKey(rows);
    for (const split of upcoming) {
      if (!collected.has(keyOf(split))) {
        await this.stockSplitRepository.delete({
          id: split.id,
          effectiveDate: split.effectiveDate,
          source,
        });
      }
    }
    for (const split of manual) {
      collected.delete(keyOf(split));
    }
    await upsertInChunks(
      this.stockSplitRepository,
      [...collected.values()].map((row) => ({ ...row, source })),
      ['id', 'effectiveDate'],
    );
    return collected.size;
  }

  /** 원천이 같은 종목·날짜를 여러 번 줄 수 있어 하나만 남긴다. 비율이 다르면 마지막 값을 쓰고 경고를 남긴다 */
  private uniqueByKey(rows: StockSplitRow[]): Map<string, StockSplitRow> {
    const unique = new Map<string, StockSplitRow>();
    for (const row of rows) {
      const previous = unique.get(keyOf(row));
      if (
        previous &&
        (previous.ratioFrom !== row.ratioFrom || previous.ratioTo !== row.ratioTo)
      ) {
        this.logger.warn(
          `${row.id} ${row.effectiveDate} 분할이 비율이 다르게 여러 건: ${previous.ratioFrom}→${previous.ratioTo}, ${row.ratioFrom}→${row.ratioTo} (마지막 값 사용)`,
        );
      }
      unique.set(keyOf(row), row);
    }
    return unique;
  }
}

const keyOf = (split: Pick<StockSplit, 'id' | 'effectiveDate'>): string =>
  `${split.id}|${split.effectiveDate}`;
