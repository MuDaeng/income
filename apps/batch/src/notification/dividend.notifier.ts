import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  type DeliveryResult,
  errorMessage,
  NotificationConsent,
  NotificationSender,
  NotificationType,
  todayInSeoul,
  WebPushClient,
} from '@app/common';
import {
  DividendNotificationCalculator,
  type DividendNotificationType,
} from './dividend-notification.calculator.js';
import { dividendMessage } from './notification-message.js';

const DIVIDEND_TYPES: DividendNotificationType[] = [
  NotificationType.EX_DIVIDEND,
  NotificationType.DIVIDEND_PAID,
  NotificationType.DIVIDEND_CUT,
];

/** 종류별 결과. users는 알림을 보낸 사용자 수, 나머지는 기기 수 */
export type NotificationCounts = DeliveryResult & { users: number };

export type DividendNotifierResult =
  | { skipped: true }
  | Partial<Record<DividendNotificationType, NotificationCounts>>;

/** 동의한 사용자에게 오늘의 배당 알림을 종류마다 한 건씩 보낸다 (notifications 잡) */
@Injectable()
export class DividendNotifier {
  private readonly logger = new Logger(DividendNotifier.name);

  constructor(
    @InjectRepository(NotificationConsent)
    private readonly notificationConsentRepository: Repository<NotificationConsent>,
    private readonly dividendNotificationCalculator: DividendNotificationCalculator,
    private readonly notificationSender: NotificationSender,
    private readonly webPushClient: WebPushClient,
  ) {}

  /**
   * 서버에 키가 없으면 아무것도 하지 않고 { skipped: true }.
   * 한 사용자의 오류가 다른 사용자의 알림을 막지 않게 끝까지 보내고, 오류가 있었으면 마지막에 던진다.
   * 푸시 서비스가 거절한 것은 오류가 아니라 failed로 센다
   */
  async notifyToday(): Promise<DividendNotifierResult> {
    if (this.webPushClient.publicKey === null) {
      return { skipped: true };
    }
    const today = todayInSeoul();
    const consents = await this.notificationConsentRepository.findBy({
      type: In(DIVIDEND_TYPES),
      agreed: true,
    });
    const result: Partial<
      Record<DividendNotificationType, NotificationCounts>
    > = {};
    let errors = 0;
    for (const type of DIVIDEND_TYPES) {
      const counts = { users: 0, sent: 0, expired: 0, failed: 0 };
      const targets = await this.dividendNotificationCalculator.calculate(
        type,
        consents
          .filter((consent) => consent.type === type)
          .map(({ userId }) => userId),
        today,
      );
      for (const target of targets) {
        try {
          const delivery = await this.notificationSender.notify(
            target.userId,
            type,
            today,
            dividendMessage(type, target, today),
          );
          if (delivery) {
            counts.users += 1;
            counts.sent += delivery.sent;
            counts.expired += delivery.expired;
            counts.failed += delivery.failed;
          }
        } catch (error) {
          errors += 1;
          this.logger.error(
            `${type} 알림 오류 (사용자 ${target.userId}): ${errorMessage(error)}`,
          );
        }
      }
      result[type] = counts;
    }
    if (errors > 0) {
      throw new Error(
        `알림 ${errors}건 처리 중 오류 (나머지는 보냄: ${JSON.stringify(result)})`,
      );
    }
    return result;
  }
}
