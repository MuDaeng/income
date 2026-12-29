import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Account,
  DailyExchangeRate,
  Dividend,
  ExchangeRateReader,
  NotificationConsent,
  NotificationDeliveryModule,
  PurchaseDateBalance,
  Security,
  SecuritySearch,
  StockSplit,
  TaxFreeDividend,
  TaxFreeDividendReader,
  TradingDayModule,
  UserBalance,
} from '@app/common';
import { BatchFailureNotifier } from './batch-failure.notifier.js';
import { DividendNotificationCalculator } from './dividend-notification.calculator.js';
import { DividendNotifier } from './dividend.notifier.js';

/** 배당 알림(notifications 잡)과 잡 실패 알림. UserBalance는 매수분의 관계 때문에 등록한다 */
@Module({
  imports: [
    NotificationDeliveryModule,
    TradingDayModule,
    TypeOrmModule.forFeature([
      Account,
      DailyExchangeRate,
      Dividend,
      NotificationConsent,
      PurchaseDateBalance,
      Security,
      SecuritySearch,
      StockSplit,
      TaxFreeDividend,
      UserBalance,
    ]),
  ],
  providers: [
    DividendNotifier,
    BatchFailureNotifier,
    DividendNotificationCalculator,
    ExchangeRateReader,
    TaxFreeDividendReader,
  ],
  exports: [DividendNotifier, BatchFailureNotifier, NotificationDeliveryModule],
})
export class BatchNotificationModule {}
