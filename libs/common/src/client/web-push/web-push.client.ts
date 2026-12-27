import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ConfigType } from '@nestjs/config';
import { sendNotification, WebPushError } from 'web-push';
import { errorMessage } from '../../base/error-message.js';
import { webPushConfig } from '../../config/web-push.config.js';
import { isPushEndpoint } from './push-endpoint.js';
import type { PushMessage, PushResult, PushTarget } from './web-push.types.js';

/** 기기가 꺼져 있을 때 푸시 서비스가 보관하는 시간(초). 그날 알림이라 반나절이 지나면 버린다 */
const TTL_SECONDS = 12 * 60 * 60;
/** 응답이 없을 때 포기하는 시간 */
const TIMEOUT_MS = 10_000;
/** 구독이 없어졌다는 응답 (RFC 8030) */
const EXPIRED_STATUSES = [404, 410];

/**
 * 브라우저 푸시 서비스로 알림 한 건을 보낸다 (web-push: VAPID 서명과 본문 암호화).
 * 리다이렉트는 따라가지 않고 실패로 본다 (web-push는 https.request를 그대로 쓴다)
 */
@Injectable()
export class WebPushClient {
  private readonly logger = new Logger(WebPushClient.name);

  constructor(
    @Inject(webPushConfig.KEY)
    private readonly webPush: ConfigType<typeof webPushConfig>,
  ) {}

  /** 브라우저가 구독할 때 쓰는 공개 키. 서버에 키가 다 있지 않으면 null이고, 그러면 알림 기능이 꺼진 것이다 */
  get publicKey(): string | null {
    return this.vapidDetails?.publicKey ?? null;
  }

  /** 실패해도 예외를 던지지 않는다. 로그에는 구독 주소·키 없이 푸시 서비스 host와 상태만 남긴다 */
  async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
    const vapidDetails = this.vapidDetails;
    if (!vapidDetails || !isPushEndpoint(target.endpoint)) {
      return 'FAILED';
    }
    try {
      await withDeadline(
        sendNotification(
          {
            endpoint: target.endpoint,
            keys: { p256dh: target.p256dh, auth: target.auth },
          },
          JSON.stringify(message),
          { vapidDetails, TTL: TTL_SECONDS, timeout: TIMEOUT_MS },
        ),
      );
      return 'SENT';
    } catch (error) {
      if (
        error instanceof WebPushError &&
        EXPIRED_STATUSES.includes(error.statusCode)
      ) {
        return 'EXPIRED';
      }
      this.logger.warn(
        `푸시 발송 실패 ${new URL(target.endpoint).hostname}: ${reasonOf(error)}`,
      );
      return 'FAILED';
    }
  }

  private get vapidDetails() {
    const { publicKey, privateKey, subject } = this.webPush;
    return publicKey && privateKey && subject
      ? { publicKey, privateKey, subject }
      : null;
  }
}

/** WebPushError에는 구독 주소와 응답 본문이 들어 있어 상태 코드만 꺼낸다 */
const reasonOf = (error: unknown): string =>
  error instanceof WebPushError
    ? String(error.statusCode)
    : errorMessage(error);

/** web-push의 timeout은 소켓이 조용할 때만 걸리고, 응답 도중 끊기면 끝나지 않으므로 전체 시간도 제한한다 */
const withDeadline = async (sending: Promise<unknown>): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('시간 초과')), TIMEOUT_MS);
  });
  try {
    await Promise.race([sending, deadline]);
  } finally {
    clearTimeout(timer);
  }
};
