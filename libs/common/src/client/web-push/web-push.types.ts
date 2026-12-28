/** 브라우저 PushSubscription.toJSON()의 값 */
export interface PushTarget {
  endpoint: string;
  /** 브라우저 공개 키 (base64url) */
  p256dh: string;
  /** 인증 비밀 값 (base64url) */
  auth: string;
}

/** service worker가 받는 알림. 잠금 화면에 보이므로 보유 수량을 넣지 않는다. 받을 배당금이 들어 있을 수 있어 로그에 남기지 않는다 */
export interface PushMessage {
  title: string;
  body: string;
  /** 누르면 열 앱 안의 상대 경로 (예: '/dividends') */
  url: `/${string}`;
}

/** SENT: 푸시 서비스가 받음, EXPIRED: 없어진 구독(404·410)이라 지워야 함, FAILED: 그 밖의 실패 */
export type PushResult = 'SENT' | 'EXPIRED' | 'FAILED';
