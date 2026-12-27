import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WebPushClient } from '../client/web-push/web-push.client.js';
import type { PushMessage } from '../client/web-push/web-push.types.js';
import { Rule } from '../user/rule.enum.js';
import { UserRule } from '../user/user-rule.entity.js';
import { NotificationConsent } from './notification-consent.entity.js';
import { NotificationLogWriter } from './notification-log.writer.js';
import {
  ADMIN_NOTIFICATION_TYPES,
  NotificationType,
} from './notification-type.enum.js';
import { PushSubscription } from './push-subscription.entity.js';

/** 기기 수 기준 발송 결과 */
export interface DeliveryResult {
  /** 푸시 서비스가 받은 기기 */
  sent: number;
  /** 구독이 없어져 지운 기기 */
  expired: number;
  /** 그 밖의 이유로 실패한 기기 */
  failed: number;
}

/** 사용자의 모든 기기로 알림을 보낸다 */
@Injectable()
export class NotificationSender {
  constructor(
    @InjectRepository(PushSubscription)
    private readonly pushSubscriptionRepository: Repository<PushSubscription>,
    @InjectRepository(NotificationConsent)
    private readonly notificationConsentRepository: Repository<NotificationConsent>,
    @InjectRepository(UserRule)
    private readonly userRuleRepository: Repository<UserRule>,
    private readonly notificationLogWriter: NotificationLogWriter,
    private readonly webPushClient: WebPushClient,
  ) {}

  /**
   * 동의한 알림을 한 번만 보낸다. 보내지 않았으면(기기 없음, 이미 보냄, 동의 안 함) null.
   * 먼저 발송 기록을 선점하고, 보내기 직전에 동의(관리자 알림은 관리자 권한도)를 다시 확인한다.
   * 모든 기기에서 실패해도 선점을 풀지 않는다: 시간 초과로 실패한 알림이 실제로는 갔을 수 있어 다시 보내면 두 번 간다
   */
  async notify(
    userId: number,
    type: NotificationType,
    dedupeKey: string,
    message: PushMessage,
  ): Promise<DeliveryResult | null> {
    // 기기가 없으면 선점하지 않는다 (그날 기기를 등록하고 잡을 다시 돌리면 받을 수 있게)
    if (!(await this.pushSubscriptionRepository.existsBy({ userId }))) {
      return null;
    }
    if (!(await this.notificationLogWriter.claim(userId, type, dedupeKey))) {
      return null;
    }
    return (await this.canReceive(userId, type))
      ? this.sendToDevices(userId, message)
      : null;
  }

  /** 동의·중복 확인 없이 지금 등록된 모든 기기로 보낸다 (시험 알림). 없어진 구독은 지우고, 나머지 실패는 세기만 한다 */
  async sendToDevices(
    userId: number,
    message: PushMessage,
  ): Promise<DeliveryResult> {
    const subscriptions = await this.pushSubscriptionRepository.findBy({
      userId,
    });
    const results = await Promise.all(
      subscriptions.map(async (subscription) => {
        const result = await this.webPushClient.send(subscription, message);
        if (result === 'EXPIRED') {
          await this.pushSubscriptionRepository.delete({
            userId,
            endpointHash: subscription.endpointHash,
          });
        }
        return result;
      }),
    );
    const count = (result: (typeof results)[number]) =>
      results.filter((value) => value === result).length;
    return {
      sent: count('SENT'),
      expired: count('EXPIRED'),
      failed: count('FAILED'),
    };
  }

  private async canReceive(
    userId: number,
    type: NotificationType,
  ): Promise<boolean> {
    const agreed = await this.notificationConsentRepository.existsBy({
      userId,
      type,
      agreed: true,
    });
    return (
      agreed &&
      (!ADMIN_NOTIFICATION_TYPES.includes(type) ||
        (await this.userRuleRepository.existsBy({
          id: userId,
          rule: Rule.ADMIN,
        })))
    );
  }
}
