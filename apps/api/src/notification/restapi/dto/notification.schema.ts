import { z } from 'zod';
import {
  isPushEndpoint,
  NotificationType,
  PUSH_ENDPOINT_MAX_LENGTH,
} from '@app/common';

export const updateNotificationConsentSchema = z.object({
  type: z.enum(NotificationType),
  agreed: z.boolean(),
});
export type UpdateNotificationConsentRequest = z.infer<
  typeof updateNotificationConsentSchema
>;

/** 브라우저 PushSubscription.toJSON() 그대로 (expirationTime 등 나머지 값은 무시) */
export const registerPushSubscriptionSchema = z.object({
  /** 알려진 푸시 서비스의 https 주소만 */
  endpoint: z
    .string()
    .refine(isPushEndpoint, '지원하지 않는 푸시 서비스 주소입니다.'),
  keys: z.object({
    /** 브라우저 공개 키 65바이트 (패딩 없는 base64url) */
    p256dh: z
      .string()
      .regex(/^[A-Za-z0-9_-]{87}$/, '65바이트 base64url이어야 합니다.'),
    /** 인증 비밀 값 16바이트 (패딩 없는 base64url) */
    auth: z
      .string()
      .regex(/^[A-Za-z0-9_-]{22}$/, '16바이트 base64url이어야 합니다.'),
  }),
});
export type RegisterPushSubscriptionRequest = z.infer<
  typeof registerPushSubscriptionSchema
>;

export const deletePushSubscriptionSchema = z.object({
  endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX_LENGTH),
});
export type DeletePushSubscriptionRequest = z.infer<
  typeof deletePushSubscriptionSchema
>;
