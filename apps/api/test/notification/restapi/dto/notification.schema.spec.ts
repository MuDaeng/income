import {
  deletePushSubscriptionSchema,
  registerPushSubscriptionSchema,
  updateNotificationConsentSchema,
} from '../../../../src/notification/restapi/dto/notification.schema.js';

const SUBSCRIPTION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) },
};

describe('registerPushSubscriptionSchema', () => {
  const accepts = (value: unknown) =>
    registerPushSubscriptionSchema.safeParse(value).success;

  it('PushSubscription.toJSON() 그대로 받고 모르는 값은 버린다', () => {
    expect(
      registerPushSubscriptionSchema.parse({ ...SUBSCRIPTION, expirationTime: null }),
    ).toEqual(SUBSCRIPTION);
  });

  it('푸시 서비스가 아닌 주소와 잘못된 키는 거절한다', () => {
    expect(accepts({ ...SUBSCRIPTION, endpoint: 'https://192.168.0.1/a' })).toBe(false);
    expect(accepts({ ...SUBSCRIPTION, keys: { ...SUBSCRIPTION.keys, p256dh: 'short' } })).toBe(false);
    expect(accepts({ ...SUBSCRIPTION, keys: { ...SUBSCRIPTION.keys, auth: '한글' } })).toBe(false);
    expect(accepts({ endpoint: SUBSCRIPTION.endpoint })).toBe(false);
  });

  it('오류 메시지에 입력한 주소와 키가 들어가지 않는다', () => {
    const { error } = registerPushSubscriptionSchema.safeParse({
      endpoint: 'https://evil.example/secret-token',
      keys: { p256dh: 'secret-p256dh', auth: 'secret-auth' },
    });
    expect(JSON.stringify(error!.issues)).not.toContain('secret');
  });
});

describe('updateNotificationConsentSchema', () => {
  it('정해진 종류와 boolean만 받는다', () => {
    const accepts = (value: unknown) =>
      updateNotificationConsentSchema.safeParse(value).success;
    expect(accepts({ type: 'EX_DIVIDEND', agreed: true })).toBe(true);
    expect(accepts({ type: 'UNKNOWN', agreed: true })).toBe(false);
    expect(accepts({ type: 'EX_DIVIDEND', agreed: 'true' })).toBe(false);
    expect(accepts({ type: 'EX_DIVIDEND' })).toBe(false);
  });
});

describe('deletePushSubscriptionSchema', () => {
  it('빈 주소와 너무 긴 주소는 거절한다', () => {
    const accepts = (endpoint: string) =>
      deletePushSubscriptionSchema.safeParse({ endpoint }).success;
    expect(accepts('https://fcm.googleapis.com/a')).toBe(true);
    expect(accepts('')).toBe(false);
    expect(accepts('a'.repeat(2049))).toBe(false);
  });
});
