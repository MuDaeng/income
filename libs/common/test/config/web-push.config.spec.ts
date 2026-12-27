import { webPushConfig } from '../../src/config/web-push.config.js';

describe('webPushConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('VAPID 환경변수를 읽는다', () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', 'public');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private');
    vi.stubEnv('VAPID_SUBJECT', 'https://example.com');

    expect(webPushConfig()).toEqual({
      publicKey: 'public',
      privateKey: 'private',
      subject: 'https://example.com',
    });
  });

  it.each([[undefined], ['']])('값이 %s이면 null이다', (value) => {
    vi.stubEnv('VAPID_PUBLIC_KEY', value);
    vi.stubEnv('VAPID_PRIVATE_KEY', value);
    vi.stubEnv('VAPID_SUBJECT', value);

    expect(webPushConfig()).toEqual({
      publicKey: null,
      privateKey: null,
      subject: null,
    });
  });
});
