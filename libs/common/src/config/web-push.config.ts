import { registerAs } from '@nestjs/config';

export interface WebPushSettings {
  /** VAPID 공개 키 (base64url). 브라우저가 구독할 때도 쓰므로 GET /notifications/settings로 내보낸다 */
  publicKey: string | null;
  /** VAPID 비밀 키 (base64url). 응답·로그에 남기지 않는다 */
  privateKey: string | null;
  /** 푸시 서비스가 문제를 알릴 연락처 ('mailto:' 또는 'https:' 주소) */
  subject: string | null;
}

/**
 * 웹 푸시(VAPID) 키. 하나라도 없거나 비어 있으면(null) 알림 기능 전체가 꺼진다 (WebPushClient.publicKey가 null).
 * 키 쌍을 바꾸면 저장된 구독을 모두 쓸 수 없게 된다
 */
export const webPushConfig = registerAs(
  'webPush',
  (): WebPushSettings => ({
    publicKey: process.env.VAPID_PUBLIC_KEY || null,
    privateKey: process.env.VAPID_PRIVATE_KEY || null,
    subject: process.env.VAPID_SUBJECT || null,
  }),
);
