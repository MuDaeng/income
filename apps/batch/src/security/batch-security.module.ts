import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Account,
  DomesticDividendModule,
  PurchaseDateBalance,
  Security,
  UserBalance,
} from '@app/common';
import { HeldDividendRefresher } from './held-dividend.refresher.js';

/** 보유 종목의 국내 배당·분할 수집(domestic-dividends 잡). Account·UserBalance는 매수분의 관계 때문에 등록한다 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Account,
      PurchaseDateBalance,
      Security,
      UserBalance,
    ]),
    DomesticDividendModule,
  ],
  providers: [HeldDividendRefresher],
  exports: [HeldDividendRefresher],
})
export class BatchSecurityModule {}
