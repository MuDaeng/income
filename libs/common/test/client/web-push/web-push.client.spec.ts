import { Logger } from '@nestjs/common';
import { sendNotification, WebPushError } from 'web-push';
import { WebPushClient } from '../../../src/client/web-push/web-push.client.js';

vi.mock('web-push', () => ({
  sendNotification: vi.fn(),
  WebPushError: class extends Error {
    constructor(
      message: string,
      readonly statusCode: number,
      readonly headers: object,
      readonly body: string,
      readonly endpoint: string,
    ) {
      super(message);
    }
  },
}));

const KEYS = {
  publicKey: 'public',
  privateKey: 'private',
  subject: 'mailto:test@example.com',
};
const TARGET = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/secret-token',
  p256dh: 'secret-p256dh',
  auth: 'secret-auth',
};
const MESSAGE = { title: '제목', body: '본문', url: '/dividends' as const };

const responded = (status: number) =>
  new WebPushError('Received unexpected response code', status, {}, 'body', TARGET.endpoint);

describe('WebPushClient', () => {
  const send = vi.mocked(sendNotification);
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('구독과 VAPID 키로 { title, body, url }을 보낸다', async () => {
    send.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    const client = new WebPushClient(KEYS);

    expect(client.publicKey).toBe('public');
    await expect(client.send(TARGET, MESSAGE)).resolves.toBe('SENT');
    const [subscription, payload, options] = send.mock.calls[0];
    expect(subscription).toEqual({
      endpoint: TARGET.endpoint,
      keys: { p256dh: TARGET.p256dh, auth: TARGET.auth },
    });
    expect(JSON.parse(payload as string)).toEqual(MESSAGE);
    expect(options).toMatchObject({ vapidDetails: KEYS });
  });

  it.each(['publicKey', 'privateKey', 'subject'] as const)(
    '%s가 없으면 기능이 꺼지고 보내지 않는다',
    async (missing) => {
      const client = new WebPushClient({ ...KEYS, [missing]: null });

      expect(client.publicKey).toBeNull();
      await expect(client.send(TARGET, MESSAGE)).resolves.toBe('FAILED');
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('저장된 주소라도 푸시 서비스가 아니면 요청하지 않는다', async () => {
    await expect(
      new WebPushClient(KEYS).send({ ...TARGET, endpoint: 'https://10.0.0.1/a' }, MESSAGE),
    ).resolves.toBe('FAILED');
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    [404, 'EXPIRED'],
    [410, 'EXPIRED'],
    [302, 'FAILED'],
    [403, 'FAILED'],
    [429, 'FAILED'],
    [500, 'FAILED'],
  ])('응답 %i → %s', async (status, expected) => {
    send.mockRejectedValue(responded(status));
    await expect(new WebPushClient(KEYS).send(TARGET, MESSAGE)).resolves.toBe(expected);
  });

  it('실패 로그에 구독 주소와 키를 남기지 않는다', async () => {
    send.mockRejectedValue(responded(500));
    await new WebPushClient(KEYS).send(TARGET, MESSAGE);

    expect(warn).toHaveBeenCalledWith('푸시 발송 실패 fcm.googleapis.com: 500');
  });

  it('응답이 끝나지 않으면 10초 뒤 실패로 본다', async () => {
    vi.useFakeTimers();
    send.mockReturnValue(new Promise(() => undefined));
    const result = new WebPushClient(KEYS).send(TARGET, MESSAGE);

    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toBe('FAILED');
  });
});
