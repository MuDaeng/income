import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KisModule } from '../client/kis/kis.module.js';
import { DividendFetcher } from './dividend.fetcher.js';
import { DividendWriter } from './dividend.writer.js';
import { Dividend } from './dividend.entity.js';
import { DomesticDividendRefresher } from './domestic-dividend.refresher.js';
import { SecuritySearch } from './security-seacrh.entity.js';
import { SecuritySearchWriter } from './security-search.writer.js';
import { Security } from './security.entity.js';
import { StockSplit } from './stock-split.entity.js';
import { StockSplitFetcher } from './stock-split.fetcher.js';
import { StockSplitWriter } from './stock-split.writer.js';
import { TradingDayModule } from './trading-day.module.js';

/** 국내 배당·분할의 종목별 하루 한 번 갱신(KIS). api의 SecurityRefresher와 batch의 domestic-dividends 잡이 쓴다 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Security,
      Dividend,
      SecuritySearch,
      StockSplit,
    ]),
    KisModule,
    TradingDayModule,
  ],
  providers: [
    DomesticDividendRefresher,
    DividendFetcher,
    DividendWriter,
    StockSplitFetcher,
    StockSplitWriter,
    SecuritySearchWriter,
  ],
  exports: [DomesticDividendRefresher, SecuritySearchWriter],
})
export class DomesticDividendModule {}
