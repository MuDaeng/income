import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, QueryFailedError, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import {
  ADMIN_NOTIFICATION_TYPES,
  NotificationConsent,
  NotificationSender,
  NotificationType,
  PushSubscription,
  Rule,
  upsertInChunks,
  WebPushClient,
} from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { AccountWriter } from '../../user/account.writer.js';
import type {
  NotificationConsentDto,
  NotificationSettingsResponse,
  NotificationTestResponse,
} from './dto/notification.dto.js';
import type {
  DeletePushSubscriptionRequest,
  RegisterPushSubscriptionRequest,
  UpdateNotificationConsentRequest,
} from './dto/notification.schema.js';

/** 사용자 한 명이 등록할 수 있는 기기(구독) 수. 넘으면 가장 오래전에 등록한 것부터 지운다 */
export const MAX_SUBSCRIPTIONS_PER_USER = 10;

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectRepository(NotificationConsent)
    private readonly notificationConsentRepository: Repository<NotificationConsent>,
    @InjectRepository(PushSubscription)
    private readonly pushSubscriptionRepository: Repository<PushSubscription>,
    private readonly accountWriter: AccountWriter,
    private readonly notificationSender: NotificationSender,
    private readonly webPushClient: WebPushClient,
  ) {}

  async getSettings(authUser: AuthUser): Promise<NotificationSettingsResponse> {
    const consents = await this.notificationConsentRepository.findBy({
      userId: authUser.id,
    });
    const { publicKey } = this.webPushClient;
    return {
      enabled: publicKey !== null,
      publicKey,
      types: Object.values(NotificationType)
        .filter((type) => canUse(authUser, type))
        .map((type) =>
          toConsentDto(
            type,
            consents.find((consent) => consent.type === type),
          ),
        ),
    };
  }

  /** 동의·철회 저장. 이미 같은 상태면 시각을 바꾸지 않는다 */
  async updateConsent(
    authUser: AuthUser,
    { type, agreed }: UpdateNotificationConsentRequest,
  ): Promise<NotificationConsentDto> {
    if (!canUse(authUser, type)) {
      throw new ForbiddenException('관리자만 받을 수 있는 알림입니다.');
    }
    const key = { userId: authUser.id, type };
    const current = await this.notificationConsentRepository.findOneBy(key);
    if ((current?.agreed ?? false) === agreed) {
      return toConsentDto(type, current);
    }
    const now = new Date();
    await upsertInChunks(
      this.notificationConsentRepository,
      [
        agreed || !current
          ? { ...key, agreed, agreedAt: now, withdrawnAt: null }
          : { ...key, agreed, agreedAt: current.agreedAt, withdrawnAt: now },
      ],
      ['userId', 'type'],
    );
    return toConsentDto(
      type,
      await this.notificationConsentRepository.findOneBy(key),
    );
  }

  /**
   * 이 브라우저의 구독 등록. 같은 구독을 다시 보내면 키만 바꾼다.
   * 다른 사용자가 등록한 같은 구독은 지운다 (공용 PC에서 이전 사용자의 알림이 오지 않게)
   */
  @Transactional()
  async registerSubscription(
    authUser: AuthUser,
    { endpoint, keys }: RegisterPushSubscriptionRequest,
  ): Promise<void> {
    this.assertEnabled();
    const userId = authUser.id;
    const endpointHash = hashEndpoint(endpoint);
    try {
      await this.accountWriter.lockOwner(userId);
      await this.pushSubscriptionRepository.delete({
        endpointHash,
        userId: Not(userId),
      });
      const others = await this.pushSubscriptionRepository.find({
        select: { userId: true, endpointHash: true },
        where: { userId, endpointHash: Not(endpointHash) },
        order: { updatedAt: 'DESC' },
      });
      const excess = others.slice(MAX_SUBSCRIPTIONS_PER_USER - 1);
      if (excess.length > 0) {
        await this.pushSubscriptionRepository.delete({
          userId,
          endpointHash: In(excess.map((row) => row.endpointHash)),
        });
      }
      await upsertInChunks(
        this.pushSubscriptionRepository,
        [{ userId, endpointHash, endpoint, ...keys }],
        ['userId', 'endpointHash'],
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      // DB 오류 객체에는 SQL 값(구독 주소·키)이 들어 있어, 그대로 던지면 Nest가 로그에 남긴다
      this.logger.error(`푸시 구독 저장 실패: ${dbErrorCode(error)}`);
      throw new InternalServerErrorException();
    }
  }

  /** 내 구독만 지운다. 알림이 꺼져 있어도 지울 수 있다 */
  async deleteSubscription(
    authUser: AuthUser,
    { endpoint }: DeletePushSubscriptionRequest,
  ): Promise<void> {
    await this.pushSubscriptionRepository.delete({
      userId: authUser.id,
      endpointHash: hashEndpoint(endpoint),
    });
  }

  /** 동의·중복 확인 없이 내 모든 기기로 시험 알림을 보낸다 */
  async sendTest(authUser: AuthUser): Promise<NotificationTestResponse> {
    this.assertEnabled();
    return this.notificationSender.sendToDevices(authUser.id, {
      title: '시험 알림',
      body: '이 기기에서 알림을 받을 수 있습니다.',
      url: '/',
    });
  }

  private assertEnabled(): void {
    if (this.webPushClient.publicKey === null) {
      throw new ConflictException('알림 기능이 아직 켜져 있지 않습니다.');
    }
  }
}

const canUse = (authUser: AuthUser, type: NotificationType): boolean =>
  !ADMIN_NOTIFICATION_TYPES.includes(type) ||
  authUser.rules.includes(Rule.ADMIN);

const toConsentDto = (
  type: NotificationType,
  consent: NotificationConsent | null | undefined,
): NotificationConsentDto => ({
  type,
  agreed: consent?.agreed ?? false,
  agreedAt: consent?.agreed ? consent.agreedAt : null,
});

const hashEndpoint = (endpoint: string): string =>
  createHash('sha256').update(endpoint).digest('hex');

const dbErrorCode = (error: unknown): string =>
  error instanceof QueryFailedError
    ? ((error.driverError as { code?: string }).code ?? error.name)
    : error instanceof Error
      ? error.name
      : 'unknown';
