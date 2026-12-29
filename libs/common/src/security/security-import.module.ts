import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataGoKrModule } from '../client/data-go-kr/data-go-kr.module.js';
import { KisModule } from '../client/kis/kis.module.js';
import { MassiveModule } from '../client/massive/massive.module.js';
import { TossModule } from '../client/toss/toss.module.js';
import { DailyExchangeRate } from './daily-exchange-rate.entity.js';
import { DailySecurity } from './daily-security.entity.js';
import { Dividend } from './dividend.entity.js';
import { DividendWriter } from './dividend.writer.js';
import { DomesticDailyPriceFetcher } from './domestic-daily-price.fetcher.js';
import { ExchangeRateFetcher } from './exchange-rate.fetcher.js';
import { MarketHoliday } from './market-holiday.entity.js';
import { MarketHolidayFetcher } from './market-holiday.fetcher.js';
import { MarketHolidayWriter } from './market-holiday.writer.js';
import { Security } from './security.entity.js';
import { SecurityFetcher } from './security.fetcher.js';
import { StockSplit } from './stock-split.entity.js';
import { StockSplitWriter } from './stock-split.writer.js';
import { TradingDayModule } from './trading-day.module.js';
import { UsDailyPriceFetcher } from './us-daily-price.fetcher.js';
import { UsDividendFetcher } from './us-dividend.fetcher.js';
import { UsStockSplitFetcher } from './us-stock-split.fetcher.js';

/**
 * 대량 수집: Toss 종목 목록(SecurityFetcher), Massive USD/KRW 환율(ExchangeRateFetcher),
 * Massive 미국 주식 일별 시세(UsDailyPriceFetcher)·현금배당(UsDividendFetcher)·분할(UsStockSplitFetcher), data.go.kr 국내 주식·ETF 일별 시세(DomesticDailyPriceFetcher),
 * KIS·Massive 휴장일(MarketHolidayFetcher).
 * batch 일배치가 쓰고, api는 관리자 일회용 국내 시세 전체 적재에서만 쓴다
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Security,
      DailySecurity,
      DailyExchangeRate,
      Dividend,
      StockSplit,
      MarketHoliday,
    ]),
    TossModule,
    MassiveModule,
    DataGoKrModule,
    KisModule,
    TradingDayModule,
  ],
  providers: [
    SecurityFetcher,
    ExchangeRateFetcher,
    UsDailyPriceFetcher,
    UsDividendFetcher,
    DividendWriter,
    UsStockSplitFetcher,
    StockSplitWriter,
    DomesticDailyPriceFetcher,
    MarketHolidayFetcher,
    MarketHolidayWriter,
  ],
  exports: [
    SecurityFetcher,
    ExchangeRateFetcher,
    UsDailyPriceFetcher,
    UsDividendFetcher,
    UsStockSplitFetcher,
    DomesticDailyPriceFetcher,
    MarketHolidayFetcher,
  ],
})
export class SecurityImportModule {}
