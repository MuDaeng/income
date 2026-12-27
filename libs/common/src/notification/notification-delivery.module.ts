import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebPushModule } from '../client/web-push/web-push.module.js';
import { UserRule } from '../user/user-rule.entity.js';
import { User } from '../user/user.entity.js';
import { NotificationConsent } from './notification-consent.entity.js';
import { NotificationLog } from './notification-log.entity.js';
import { NotificationLogWriter } from './notification-log.writer.js';
import { NotificationSender } from './notification.sender.js';
import { PushSubscription } from './push-subscription.entity.js';

/** 웹 푸시 발송. api는 시험 알림에, batch는 배당·배치 실패 알림과 발송 기록 정리에 쓴다 */
@Module({
  imports: [
    WebPushModule,
    TypeOrmModule.forFeature([
      NotificationConsent,
      PushSubscription,
      NotificationLog,
      User,
      UserRule,
    ]),
  ],
  providers: [NotificationSender, NotificationLogWriter],
  exports: [NotificationSender, NotificationLogWriter, WebPushModule],
})
export class NotificationDeliveryModule {}
