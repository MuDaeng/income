import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  NotificationConsent,
  NotificationDeliveryModule,
  PushSubscription,
} from '@app/common';
import { UserModule } from '../user/user.module.js';
import { NotificationController } from './restapi/notification.controller.js';
import { NotificationService } from './restapi/notification.service.js';

/** 웹 푸시 알림 동의와 기기(구독) 관리. 배당·배치 실패 알림 발송은 batch가 한다 */
@Module({
  imports: [
    NotificationDeliveryModule,
    UserModule,
    TypeOrmModule.forFeature([NotificationConsent, PushSubscription]),
  ],
  controllers: [NotificationController],
  providers: [NotificationService],
})
export class NotificationModule {}
