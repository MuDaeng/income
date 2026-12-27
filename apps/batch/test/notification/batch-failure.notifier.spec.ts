import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import {
  type NotificationConsent,
  type NotificationSender,
  NotificationType,
  type WebPushClient,
} from '@app/common';
import { BatchFailureNotifier } from '../../src/notification/batch-failure.notifier.js';

describe('BatchFailureNotifier', () => {
  const findBy = vi.fn();
  const notify = vi.fn();
  const client: { publicKey: string | null } = { publicKey: null };
  const notifier = new BatchFailureNotifier(
    { findBy } as unknown as Repository<NotificationConsent>,
    { notify } as unknown as NotificationSender,
    client as WebPushClient,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-27T19:00:00Z')); // 한국 12-28 04:00
    client.publicKey = 'public';
    findBy.mockResolvedValue([{ userId: 1 }]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('BATCH_FAILED에 동의한 사용자에게 잡마다 하루 한 번의 키로 보낸다', async () => {
    await notifier.notify('expired-tokens');
    expect(findBy).toHaveBeenCalledWith({
      type: NotificationType.BATCH_FAILED,
      agreed: true,
    });
    expect(notify).toHaveBeenCalledWith(
      1,
      NotificationType.BATCH_FAILED,
      'expired-tokens:2026-12-28',
      expect.objectContaining({ body: 'expired-tokens 잡이 실패했습니다.' }),
    );
  });

  it('서버에 키가 없으면 아무것도 하지 않는다', async () => {
    client.publicKey = null;
    await notifier.notify('expired-tokens');
    expect(findBy).not.toHaveBeenCalled();
  });

  it('알림이 실패해도 예외를 던지지 않는다', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    findBy.mockRejectedValue(new Error('DB 끊김'));
    await expect(notifier.notify('expired-tokens')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('[expired-tokens] 실패 알림 오류: DB 끊김');
  });
});
