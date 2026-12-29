import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DailyPriceReader } from './daily-price.reader.js';
import { DailySecurity } from './daily-security.entity.js';
import { MarketHoliday } from './market-holiday.entity.js';
import { Security } from './security.entity.js';
import { TradingDayReader } from './trading-day.reader.js';

/** 저장된 시세와 휴장일로 거래일을 읽는다 (api·batch 공용) */
@Module({
  imports: [TypeOrmModule.forFeature([Security, DailySecurity, MarketHoliday])],
  providers: [DailyPriceReader, TradingDayReader],
  exports: [DailyPriceReader, TradingDayReader],
})
export class TradingDayModule {}
