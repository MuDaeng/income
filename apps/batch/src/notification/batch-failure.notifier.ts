import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  errorMessage,
  NotificationConsent,
  NotificationSender,
  NotificationType,
  todayInSeoul,
  WebPushClient,
} from '@app/common';
import { batchFailedMessage } from './notification-message.js';

/** 잡 실패를 동의한 관리자에게 알린다 */
@Injectable()
export class BatchFailureNotifier {
  private readonly logger = new Logger(BatchFailureNotifier.name);

  constructor(
    @InjectRepository(NotificationConsent)
    private readonly notificationConsentRepository: Repository<NotificationConsent>,
    private readonly notificationSender: NotificationSender,
    private readonly webPushClient: WebPushClient,
  ) {}

  /**
   * 같은 잡은 하루(한국 날짜) 한 번만 알린다. 알림이 잡 결과를 바꾸지 않게 예외를 던지지 않고 로그만 남기고,
   * 잡으로 실행하지 않으므로 여기서 실패해도 다시 알리지 않는다
   */
  async notify(jobName: string): Promise<void> {
    try {
      if (this.webPushClient.publicKey === null) {
        return;
      }
      const admins = await this.notificationConsentRepository.findBy({
        type: NotificationType.BATCH_FAILED,
        agreed: true,
      });
      for (const { userId } of admins) {
        await this.notificationSender.notify(
          userId,
          NotificationType.BATCH_FAILED,
          `${jobName}:${todayInSeoul()}`,
          batchFailedMessage(jobName),
        );
      }
    } catch (error) {
      this.logger.error(
        `[${jobName}] 실패 알림 오류: ${errorMessage(error)}`,
      );
    }
  }
}
