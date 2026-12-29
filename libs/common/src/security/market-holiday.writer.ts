import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import type { HolidayMarket } from './holiday-market.enum.js';
import { MarketHoliday } from './market-holiday.entity.js';

/** 외부 API에서 받은 휴장일 저장 (MarketHolidayFetcher) */
@Injectable()
export class MarketHolidayWriter {
  constructor(
    @InjectRepository(MarketHoliday)
    private readonly marketHolidayRepository: Repository<MarketHoliday>,
  ) {}

  /**
   * 원천이 알려 준 기간 [from, to]의 휴장일을 dates로 맞추고 저장한 행 수를 돌려준다.
   * 휴장이 취소되면 원천에서 사라지므로 그 기간 안의 다른 날짜는 지운다. 기간 밖(지난 휴장일)은 그대로 둔다
   */
  async saveCollected(
    market: HolidayMarket,
    { from, to }: { from: string; to: string },
    dates: Iterable<string>,
  ): Promise<number> {
    const collected = new Set(dates);
    const stored = await this.marketHolidayRepository.findBy({
      market,
      date: Between(from, to),
    });
    for (const { date } of stored) {
      if (!collected.has(date)) {
        await this.marketHolidayRepository.delete({ market, date });
      }
    }
    await upsertInChunks(
      this.marketHolidayRepository,
      [...collected].map((date) => ({ market, date })),
      ['market', 'date'],
    );
    return collected.size;
  }
}
