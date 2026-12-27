import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Account,
  Dividend,
  NotificationConsent,
  NotificationDeliveryModule,
  PurchaseDateBalance,
  Security,
  StockSplit,
  UserBalance,
} from '@app/common';
import { BatchFailureNotifier } from './batch-failure.notifier.js';
import { DividendNotificationCalculator } from './dividend-notification.calculator.js';
import { DividendNotifier } from './dividend.notifier.js';

/** 배당 알림(notifications 잡)과 잡 실패 알림. Account·UserBalance는 매수분의 관계 때문에 등록한다 */
@Module({
  imports: [
    NotificationDeliveryModule,
    TypeOrmModule.forFeature([
      Account,
      Dividend,
      NotificationConsent,
      PurchaseDateBalance,
      Security,
      StockSplit,
      UserBalance,
    ]),
  ],
  providers: [
    DividendNotifier,
    BatchFailureNotifier,
    DividendNotificationCalculator,
  ],
  exports: [DividendNotifier, BatchFailureNotifier, NotificationDeliveryModule],
})
export class BatchNotificationModule {}
