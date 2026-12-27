import type { Repository } from 'typeorm';
import type { WebPushClient } from '../../src/client/web-push/web-push.client.js';
import type { PushResult, PushTarget } from '../../src/client/web-push/web-push.types.js';
import type { NotificationConsent } from '../../src/notification/notification-consent.entity.js';
import type { NotificationLogWriter } from '../../src/notification/notification-log.writer.js';
import { NotificationSender } from '../../src/notification/notification.sender.js';
import { NotificationType } from '../../src/notification/notification-type.enum.js';
import type { PushSubscription } from '../../src/notification/push-subscription.entity.js';
import type { UserRule } from '../../src/user/user-rule.entity.js';

const MESSAGE = { title: '제목', body: '본문', url: '/' as const };
const DAY = '2026-12-28';

describe('NotificationSender', () => {
  /** 사용자 1의 기기 */
  let devices: string[];
  let agreed: boolean;
  let admin: boolean;
  let claimed: Set<string>;
  const send = vi.fn<(target: PushTarget) => Promise<PushResult>>();

  const sender = new NotificationSender(
    {
      existsBy: () => Promise.resolve(devices.length > 0),
      findBy: ({ userId }: { userId: number }) =>
        Promise.resolve(
          devices.map((id) => ({ userId, endpointHash: id, endpoint: id, p256dh: 'p', auth: 'a' })),
        ),
      delete: ({ endpointHash }: { endpointHash: string }) => {
        devices = devices.filter((id) => id !== endpointHash);
        return Promise.resolve({ affected: 1 });
      },
    } as unknown as Repository<PushSubscription>,
    { existsBy: () => Promise.resolve(agreed) } as unknown as Repository<NotificationConsent>,
    { existsBy: () => Promise.resolve(admin) } as unknown as Repository<UserRule>,
    {
      claim: (...key: unknown[]) => {
        const id = key.join('|');
        const first = !claimed.has(id);
        claimed.add(id);
        return Promise.resolve(first);
      },
    } as unknown as NotificationLogWriter,
    { send } as unknown as WebPushClient,
  );
  const notify = (type = NotificationType.EX_DIVIDEND) =>
    sender.notify(1, type, DAY, MESSAGE);

  beforeEach(() => {
    devices = ['pc', 'phone'];
    agreed = true;
    admin = false;
    claimed = new Set();
    send.mockReset().mockResolvedValue('SENT');
  });

  it('동의했으면 모든 기기로 보낸다', async () => {
    await expect(notify()).resolves.toEqual({ sent: 2, expired: 0, failed: 0 });
    expect(send.mock.calls.map(([target]) => target.endpoint)).toEqual(['pc', 'phone']);
  });

  it('대상을 고른 뒤 철회했으면 보내지 않는다 (보내기 직전에 다시 확인)', async () => {
    agreed = false;
    await expect(notify()).resolves.toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('같은 알림은 동시에 불러도 한 번만 보낸다', async () => {
    const results = await Promise.all([notify(), notify()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('만료된 구독(404·410)은 지우고, 다른 기기에는 보낸다', async () => {
    send.mockResolvedValueOnce('EXPIRED');
    await expect(notify()).resolves.toEqual({ sent: 1, expired: 1, failed: 0 });
    expect(devices).toEqual(['phone']);
  });

  it('모두 실패해도 구독을 남기고, 다시 불러도 보내지 않는다', async () => {
    send.mockResolvedValue('FAILED');
    await expect(notify()).resolves.toEqual({ sent: 0, expired: 0, failed: 2 });
    expect(devices).toEqual(['pc', 'phone']);
    await expect(notify()).resolves.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('기기가 없으면 선점하지 않아, 등록한 뒤 다시 돌리면 받는다', async () => {
    devices = [];
    await expect(notify()).resolves.toBeNull();
    devices = ['pc'];
    await expect(notify()).resolves.toEqual({ sent: 1, expired: 0, failed: 0 });
  });

  it('배치 실패 알림은 동의했어도 지금 관리자가 아니면 보내지 않는다', async () => {
    await expect(notify(NotificationType.BATCH_FAILED)).resolves.toBeNull();
    expect(send).not.toHaveBeenCalled();

    admin = true;
    claimed.clear();
    await expect(notify(NotificationType.BATCH_FAILED)).resolves.toMatchObject({ sent: 2 });
  });
});
