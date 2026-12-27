import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { addYears, normalizeIsoDate, todayUtc } from '../base/iso-date.js';
import { MassiveClient } from '../client/massive/massive.client.js';
import type { MassiveSplit } from '../client/massive/massive.types.js';
import { truncateRate } from './currency-decimal.js';
import { Security } from './security.entity.js';
import { StockSplitSource } from './stock-split-source.enum.js';
import { StockSplitWriter, type StockSplitRow } from './stock-split.writer.js';
import { usdIdByMassiveTicker } from './usd-ticker-map.js';

/** Massive가 분할을 제공하는 기간 */
const PAST_YEARS = 2;

export interface ImportUsStockSplitsResult {
  from: string;
  /** Massive에서 받은 분할 수 */
  fetched: number;
  /** stock_split에 저장한 행 수 (관리자가 직접 넣은 날짜·중복 제외) */
  saved: number;
}

/** 미국 주식 분할·병합 가져오기 (batch us-daily-prices 잡) */
@Injectable()
export class UsStockSplitFetcher {
  private readonly logger = new Logger(UsStockSplitFetcher.name);

  constructor(
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly massiveClient: MassiveClient,
    private readonly stockSplitWriter: StockSplitWriter,
  ) {}

  /**
   * 분할일이 오늘(UTC) − 2년 이후인 전 종목 분할(예정 포함)을 받아 security의 USD 종목만 저장한다.
   * 호출 한 번이면 되므로 매일 전체를 다시 받아 빠진 날을 메운다
   */
  async importFromMassive(): Promise<ImportUsStockSplitsResult> {
    const today = todayUtc();
    const from = addYears(today, -PAST_YEARS);

    const idByTicker = await usdIdByMassiveTicker(this.securityRepository);
    const splits = await this.massiveClient.getSplits(from);
    const rows = splits.flatMap((split) => {
      const id = idByTicker.get(split.ticker);
      return id ? fromMassiveSplit(id, split) : [];
    });
    // 전 종목 2년치가 0건이면 원천 이상이므로, 저장된 예정 분할을 지우지 않게 건너뛴다
    const saved =
      splits.length > 0
        ? await this.stockSplitWriter.saveCollected(
            StockSplitSource.MASSIVE,
            rows,
            { today },
          )
        : 0;

    this.logger.log(`미국 분할 ${from}~: ${splits.length}건 중 ${saved}건 저장`);
    return { from, fetched: splits.length, saved };
  }
}

/** Massive 분할 한 건 → stock_split 행. 날짜가 없거나 비율이 0 이하면 건너뛴다 */
const fromMassiveSplit = (id: string, split: MassiveSplit): StockSplitRow[] => {
  const effectiveDate = normalizeIsoDate(split.execution_date);
  const ratioFrom = toRatio(split.split_from);
  const ratioTo = toRatio(split.split_to);
  return effectiveDate && new Decimal(ratioFrom).gt(0) && new Decimal(ratioTo).gt(0)
    ? [{ id, effectiveDate, ratioFrom, ratioTo }]
    : [];
};

const toRatio = (value: number): string =>
  truncateRate(Number.isFinite(value) ? value : 0);
