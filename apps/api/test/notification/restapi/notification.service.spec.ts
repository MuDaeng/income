import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { In, Not, QueryFailedError, type Repository } from 'typeorm';
import {
  type NotificationConsent,
  type NotificationSender,
  NotificationType,
  type PushSubscription,
  Rule,
  type WebPushClient,
} from '@app/common';
import {
  MAX_SUBSCRIPTIONS_PER_USER,
  NotificationService,
} from '../../../src/notification/restapi/notification.service.js';
import type { AccountWriter } from '../../../src/user/account.writer.js';

// 단위 테스트에서는 트랜잭션 컨텍스트 없이 메서드만 실행
vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => undefined,
}));

const USER = { id: 7, rules: [Rule.USER] };
const ADMIN = { id: 1, rules: [Rule.USER, Rule.ADMIN] };
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/secret-token';
const HASH = createHash('sha256').update(ENDPOINT).digest('hex');
const SUBSCRIPTION = {
  endpoint: ENDPOINT,
  keys: { p256dh: 'secret-p256dh', auth: 'secret-auth' },
};

describe('NotificationService', () => {
  const consents = { findBy: vi.fn(), findOneBy: vi.fn(), upsert: vi.fn() };
  const subscriptions = { delete: vi.fn(), find: vi.fn(), upsert: vi.fn() };
  const lockOwner = vi.fn();
  const sendToDevices = vi.fn();
  const client: { publicKey: string | null } = { publicKey: null };
  const service = new NotificationService(
    consents as unknown as Repository<NotificationConsent>,
    subscriptions as unknown as Repository<PushSubscription>,
    { lockOwner } as unknown as AccountWriter,
    { sendToDevices } as unknown as NotificationSender,
    client as WebPushClient,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    client.publicKey = 'public';
    subscriptions.find.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getSettings', () => {
    it('행이 없으면 동의하지 않은 것이고, 관리자 알림은 빠진다', async () => {
      consents.findBy.mockResolvedValue([]);
      await expect(service.getSettings(USER)).resolves.toEqual({
        enabled: true,
        publicKey: 'public',
        types: [
          { type: 'EX_DIVIDEND', agreed: false, agreedAt: null },
          { type: 'DIVIDEND_PAID', agreed: false, agreedAt: null },
          { type: 'DIVIDEND_CUT', agreed: false, agreedAt: null },
        ],
      });
      expect(consents.findBy).toHaveBeenCalledWith({ userId: 7 });
    });

    it('관리자에게는 BATCH_FAILED도 보이고, 철회한 종류는 agreedAt이 null이다', async () => {
      const agreedAt = new Date('2026-12-01T00:00:00Z');
      consents.findBy.mockResolvedValue([
        { type: NotificationType.BATCH_FAILED, agreed: true, agreedAt },
        { type: NotificationType.EX_DIVIDEND, agreed: false, agreedAt },
      ]);
      const { types } = await service.getSettings(ADMIN);
      expect(types).toHaveLength(4);
      expect(types[0]).toEqual({ type: 'EX_DIVIDEND', agreed: false, agreedAt: null });
      expect(types[3]).toEqual({ type: 'BATCH_FAILED', agreed: true, agreedAt });
    });

    it('서버에 키가 없으면 enabled false, publicKey null', async () => {
      client.publicKey = null;
      consents.findBy.mockResolvedValue([]);
      await expect(service.getSettings(USER)).resolves.toMatchObject({
        enabled: false,
        publicKey: null,
      });
    });
  });

  describe('updateConsent', () => {
    const type = NotificationType.DIVIDEND_PAID;
    const agreedAt = new Date('2026-12-01T00:00:00Z');

    it('동의하면 동의 시각을 저장한다', async () => {
      consents.findOneBy.mockResolvedValueOnce(null);
      consents.findOneBy.mockResolvedValueOnce({ agreed: true, agreedAt });
      await expect(service.updateConsent(USER, { type, agreed: true })).resolves.toEqual({
        type,
        agreed: true,
        agreedAt,
      });
      expect(consents.upsert).toHaveBeenCalledWith(
        [
          {
            userId: 7,
            type,
            agreed: true,
            agreedAt: expect.any(Date) as Date,
            withdrawnAt: null,
            updatedIp: null,
          },
        ],
        ['userId', 'type'],
      );
    });

    it('철회하면 동의 시각은 남기고 철회 시각을 저장한다', async () => {
      consents.findOneBy.mockResolvedValueOnce({ agreed: true, agreedAt });
      consents.findOneBy.mockResolvedValueOnce({ agreed: false, agreedAt });
      await expect(service.updateConsent(USER, { type, agreed: false })).resolves.toEqual({
        type,
        agreed: false,
        agreedAt: null,
      });
      expect(consents.upsert.mock.calls[0][0]).toMatchObject([
        { agreed: false, agreedAt, withdrawnAt: expect.any(Date) as Date },
      ]);
    });

    it('이미 같은 상태면 저장하지 않는다 (동의한 적 없는 철회 포함)', async () => {
      consents.findOneBy.mockResolvedValueOnce({ agreed: true, agreedAt });
      await service.updateConsent(USER, { type, agreed: true });
      consents.findOneBy.mockResolvedValueOnce(null);
      await service.updateConsent(USER, { type, agreed: false });
      expect(consents.upsert).not.toHaveBeenCalled();
    });

    it('관리자가 아니면 BATCH_FAILED는 403', async () => {
      await expect(
        service.updateConsent(USER, { type: NotificationType.BATCH_FAILED, agreed: true }),
      ).rejects.toThrow(ForbiddenException);
      expect(consents.findOneBy).not.toHaveBeenCalled();
    });
  });

  describe('registerSubscription', () => {
    it('다른 사용자가 등록한 같은 구독을 지우고 내 구독으로 저장한다', async () => {
      await service.registerSubscription(USER, SUBSCRIPTION);

      expect(lockOwner).toHaveBeenCalledWith(7);
      expect(subscriptions.delete.mock.calls).toEqual([
        [{ endpointHash: HASH, userId: Not(7) }],
      ]);
      expect(subscriptions.upsert).toHaveBeenCalledWith(
        [
          {
            userId: 7,
            endpointHash: HASH,
            endpoint: ENDPOINT,
            p256dh: 'secret-p256dh',
            auth: 'secret-auth',
            updatedIp: null,
          },
        ],
        ['userId', 'endpointHash'],
      );
    });

    it('상한을 넘으면 오래된 구독부터 지운다', async () => {
      const others = Array.from({ length: MAX_SUBSCRIPTIONS_PER_USER }, (_, i) => ({
        userId: 7,
        endpointHash: `h${i}`,
      }));
      subscriptions.find.mockResolvedValue(others);
      await service.registerSubscription(USER, SUBSCRIPTION);
      expect(subscriptions.delete).toHaveBeenLastCalledWith({
        userId: 7,
        endpointHash: In(['h9']),
      });
    });

    it('서버에 키가 없으면 409이고 저장하지 않는다', async () => {
      client.publicKey = null;
      await expect(service.registerSubscription(USER, SUBSCRIPTION)).rejects.toThrow(
        ConflictException,
      );
      expect(subscriptions.upsert).not.toHaveBeenCalled();
    });

    it('DB 오류에 담긴 구독 주소·키를 던지거나 로그에 남기지 않는다', async () => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      subscriptions.upsert.mockRejectedValue(
        new QueryFailedError(
          'INSERT',
          [ENDPOINT, 'secret-auth'],
          Object.assign(new Error('secret-token'), { code: 'ER_LOCK_DEADLOCK' }),
        ),
      );
      const error: unknown = await service
        .registerSubscription(USER, SUBSCRIPTION)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(InternalServerErrorException);
      expect((error as Error).cause).toBeUndefined();
      expect(log.mock.calls).toEqual([['푸시 구독 저장 실패: ER_LOCK_DEADLOCK']]);
    });
  });

  it('내 구독만 지운다 (키가 없어도 된다)', async () => {
    client.publicKey = null;
    await service.deleteSubscription(USER, { endpoint: ENDPOINT });
    expect(subscriptions.delete).toHaveBeenCalledWith({ userId: 7, endpointHash: HASH });
  });

  describe('sendTest', () => {
    it('요청한 사용자의 기기로만 보내고 기기별 결과를 돌려준다', async () => {
      sendToDevices.mockResolvedValue({ sent: 1, expired: 1, failed: 0 });
      await expect(service.sendTest(USER)).resolves.toEqual({ sent: 1, expired: 1, failed: 0 });
      expect(sendToDevices).toHaveBeenCalledWith(7, expect.objectContaining({ url: '/' }));
    });

    it('서버에 키가 없으면 409', async () => {
      client.publicKey = null;
      await expect(service.sendTest(USER)).rejects.toThrow(ConflictException);
    });
  });
});
