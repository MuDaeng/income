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
 * 웹 푸시(VAPID) 키. 아직 정하지 않아 모두 null이고, 하나라도 null이면 알림 기능 전체가 꺼진다
 * (WebPushClient.publicKey가 null). 키를 정하면 여기 한 곳만 바꾸면 api와 batch에서 함께 켜진다
 */
export const webPushConfig = registerAs(
  'webPush',
  (): WebPushSettings => ({
    publicKey: null,
    privateKey: null,
    subject: null,
  }),
);
