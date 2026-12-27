import { isPushEndpoint } from '../../../src/client/web-push/push-endpoint.js';

describe('isPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:APA91b',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://wns2-by3p.notify.windows.com/w/?token=BQYAAAB%2b',
    'https://web.push.apple.com/QGuQyavXutnMH',
  ])('알려진 푸시 서비스 주소는 받는다: %s', (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    ['http', 'http://fcm.googleapis.com/fcm/send/a'],
    ['내부 IP', 'https://127.0.0.1/fcm/send/a'],
    ['내부 IP (10진수 표기)', 'https://2130706433/a'],
    ['메타데이터 주소', 'https://169.254.169.254/latest/meta-data/'],
    ['IPv6', 'https://[::1]/a'],
    ['localhost', 'https://localhost/a'],
    ['앞부분만 같은 도메인', 'https://fcm.googleapis.com.evil.com/a'],
    ['하위 도메인을 받지 않는 host', 'https://evil.fcm.googleapis.com/a'],
    ['점 없이 끝만 같은 도메인', 'https://evilnotify.windows.com/a'],
    ['점 없이 끝만 같은 도메인 (Apple)', 'https://evilpush.apple.com/a'],
    ['접미사 도메인 자체', 'https://notify.windows.com/a'],
    ['끝에 점', 'https://web.push.apple.com./a'],
    ['포트', 'https://fcm.googleapis.com:8443/a'],
    ['기본 포트를 적음', 'https://fcm.googleapis.com:443/a'],
    ['사용자 정보', 'https://user:pass@fcm.googleapis.com/a'],
    ['사용자 정보로 위장한 host', 'https://fcm.googleapis.com@evil.com/a'],
    ['역슬래시', 'https://fcm.googleapis.com\\@evil.com/a'],
    ['앞 공백', ' https://fcm.googleapis.com/a'],
    ['경로 없음', 'https://fcm.googleapis.com'],
    ['주소가 아님', 'fcm.googleapis.com/a'],
    ['너무 김', `https://fcm.googleapis.com/${'a'.repeat(2048)}`],
  ])('거절한다: %s', (_, endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });
});
