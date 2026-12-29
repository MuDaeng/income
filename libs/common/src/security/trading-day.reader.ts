import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { DailyPriceReader } from './daily-price.reader.js';
import type { HolidayMarket } from './holiday-market.enum.js';
import { MarketHoliday } from './market-holiday.entity.js';
import type { TradingCalendar } from './trading-day.js';

/** 거래일 계산(trading-day.ts)에 쓰는 자료 조회. 거래일이 필요한 곳은 모두 여기서 읽는다 */
@Injectable()
export class TradingDayReader {
  constructor(
    private readonly dailyPriceReader: DailyPriceReader,
    @InjectRepository(MarketHoliday)
    private readonly marketHolidayRepository: Repository<MarketHoliday>,
  ) {}

  /** 그 시장의 [from, to] 거래일(시세가 있는 날)과 저장된 휴장일 */
  async findCalendar(
    market: HolidayMarket,
    from: string,
    to: string,
  ): Promise<TradingCalendar> {
    const [tradingDays, holidays] = await Promise.all([
      this.dailyPriceReader.findTradingDays(market, from, to),
      this.marketHolidayRepository.findBy({ market, date: Between(from, to) }),
    ]);
    return { tradingDays, holidays: new Set(holidays.map(({ date }) => date)) };
  }
}
