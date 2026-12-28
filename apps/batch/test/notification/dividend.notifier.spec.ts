import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import {
  Currency,
  type NotificationConsent,
  type NotificationSender,
  NotificationType,
  type Security,
  type WebPushClient,
} from '@app/common';
import type { DividendNotificationCalculator } from '../../src/notification/dividend-notification.calculator.js';
import { DividendNotifier } from '../../src/notification/dividend.notifier.js';

const TODAY = '2026-12-28';
const NONE = { users: 0, sent: 0, expired: 0, failed: 0 };

describe('DividendNotifier', () => {
  const findBy = vi.fn();
  const calculate = vi.fn();
  const notify = vi.fn();
  const client: { publicKey: string | null } = { publicKey: null };
  const notifier = new DividendNotifier(
    { findBy } as unknown as Repository<NotificationConsent>,
    { calculate } as unknown as DividendNotificationCalculator,
    { notify } as unknown as NotificationSender,
    client as WebPushClient,
  );
  const target = (userId: number) => ({
    userId,
    securities: [{ name: '가나전자', currency: Currency.KRW } as Security],
    exDividendDate: '2026-12-29',
    amount: { krwAmount: '777777', usdAmount: '0.000000', usdKrwAmount: null },
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-27T23:30:00Z')); // 한국 12-28 08:30
    client.publicKey = 'public';
    findBy.mockResolvedValue([
      { userId: 1, type: NotificationType.EX_DIVIDEND },
      { userId: 2, type: NotificationType.EX_DIVIDEND },
      { userId: 2, type: NotificationType.DIVIDEND_PAID },
    ]);
    calculate.mockResolvedValue([]);
    notify.mockResolvedValue({ sent: 1, expired: 0, failed: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('서버에 키가 없으면 DB도 읽지 않고 { skipped: true }', async () => {
    client.publicKey = null;
    await expect(notifier.notifyToday()).resolves.toEqual({ skipped: true });
    expect(findBy).not.toHaveBeenCalled();
  });

  it('종류마다 그 종류에 동의한 사용자만, 한국 날짜를 중복 방지 키로 보낸다', async () => {
    calculate.mockResolvedValueOnce([target(1), target(2)]);
    await expect(notifier.notifyToday()).resolves.toEqual({
      EX_DIVIDEND: { users: 2, sent: 2, expired: 0, failed: 0 },
      DIVIDEND_PAID: NONE,
      DIVIDEND_CUT: NONE,
    });
    expect(calculate.mock.calls).toEqual([
      [NotificationType.EX_DIVIDEND, [1, 2], TODAY],
      [NotificationType.DIVIDEND_PAID, [2], TODAY],
      [NotificationType.DIVIDEND_CUT, [], TODAY],
    ]);
    expect(notify).toHaveBeenCalledWith(
      1,
      NotificationType.EX_DIVIDEND,
      TODAY,
      expect.objectContaining({ title: '내일 배당락일' }),
    );
  });

  it('이미 보냈거나 그 사이 철회한 사용자는 세지 않는다', async () => {
    calculate.mockResolvedValueOnce([target(1)]);
    notify.mockResolvedValue(null);
    await expect(notifier.notifyToday()).resolves.toMatchObject({ EX_DIVIDEND: NONE });
  });

  it('한 사용자에서 오류가 나도 나머지에 보낸 뒤 실패로 끝낸다', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    calculate.mockResolvedValueOnce([target(1), target(2)]);
    notify.mockRejectedValueOnce(new Error('DB 오류'));
    const error: Error = await notifier.notifyToday().then(
      () => { throw new Error('실패해야 한다'); },
      (reason: Error) => reason,
    );
    expect(error.message).toContain('알림 1건 처리 중 오류');
    expect(notify).toHaveBeenCalledTimes(2);
    // 받을 금액은 알림에만 있고 로그와 BatchHistory(오류 메시지)에는 남지 않는다
    expect(notify.mock.calls[0][3].body).toContain('777,777원');
    expect(`${error.message} ${log.mock.calls.join()}`).not.toMatch(/777,?777/);
  });
});
