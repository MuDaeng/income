/** 구독 주소의 최대 길이 (push_subscription.endpoint 컬럼 길이) */
export const PUSH_ENDPOINT_MAX_LENGTH = 2048;

/** 푸시 서비스 host. 점으로 시작하면 그 아래 도메인만 (도메인 자체는 제외) */
const PUSH_SERVICE_HOSTS = [
  // Chrome·Edge(Android)·삼성 인터넷 등 Chromium 계열
  'fcm.googleapis.com',
  // Firefox (updates.push.services.mozilla.com)
  '.push.services.mozilla.com',
  // Windows의 Edge. WNS 문서: 하위 도메인은 바뀔 수 있고 notify.windows.com 도메인인지 확인해야 한다
  '.notify.windows.com',
  // Safari (web.push.apple.com). WebKit 안내: *.push.apple.com을 허용
  '.push.apple.com',
];

/**
 * 알려진 푸시 서비스의 구독 주소인지. 서버가 이 주소로 직접 요청하므로, 사용자가 준 임의 주소(내부망 등)를 부르지 않게 막는다.
 * 'https://<host>/' 꼴 그대로만 받아 포트(:443 포함)·사용자 정보·대문자·공백처럼 해석이 갈릴 수 있는 표기는 모두 거절한다
 */
export const isPushEndpoint = (endpoint: string): boolean => {
  if (endpoint.length > PUSH_ENDPOINT_MAX_LENGTH || !URL.canParse(endpoint)) {
    return false;
  }
  const { hostname } = new URL(endpoint);
  return (
    endpoint.startsWith(`https://${hostname}/`) &&
    PUSH_SERVICE_HOSTS.some((host) =>
      host.startsWith('.') ? hostname.endsWith(host) : hostname === host,
    )
  );
};
