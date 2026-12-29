import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KisModule } from '../client/kis/kis.module.js';
import { DailyPriceReader } from './daily-price.reader.js';
import { DailySecurity } from './daily-security.entity.js';
import { DividendFetcher } from './dividend.fetcher.js';
import { Dividend } from './dividend.entity.js';
import { DomesticDividendRefresher } from './domestic-dividend.refresher.js';
import { SecuritySearch } from './security-seacrh.entity.js';
import { SecuritySearchWriter } from './security-search.writer.js';
import { Security } from './security.entity.js';
import { StockSplit } from './stock-split.entity.js';
import { StockSplitFetcher } from './stock-split.fetcher.js';
import { StockSplitWriter } from './stock-split.writer.js';

/** 국내 배당·분할의 종목별 하루 한 번 갱신(KIS). api의 SecurityRefresher와 batch의 domestic-dividends 잡이 쓴다 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Security,
      DailySecurity,
      Dividend,
      SecuritySearch,
      StockSplit,
    ]),
    KisModule,
  ],
  providers: [
    DomesticDividendRefresher,
    DividendFetcher,
    StockSplitFetcher,
    StockSplitWriter,
    SecuritySearchWriter,
    DailyPriceReader,
  ],
  exports: [DomesticDividendRefresher, SecuritySearchWriter, DailyPriceReader],
})
export class DomesticDividendModule {}
