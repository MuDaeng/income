import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { errorMessage, type RequestLogRow, RequestLogWriter } from '@app/common';

const URL_MAX_LENGTH = 2048;
const USER_AGENT_MAX_LENGTH = 512;
const IP_MAX_LENGTH = 45;
const METHOD_MAX_LENGTH = 10;

/** req.user가 없는 인증(RefreshTokenGuard)이 검증한 사용자 id. 요청 객체가 사라지면 같이 사라진다 */
const requestUserIds = new WeakMap<Request, number>();

/** req.user를 쓰지 않는 guard가 검증한 사용자 id를 요청 기록에 남긴다 (RefreshTokenGuard의 sub) */
export const setRequestLogUserId = (req: Request, userId: number): void => {
  requestUserIds.set(req, userId);
};

/**
 * 요청마다 응답이 끝난 뒤(res 'finish') RequestLog 한 행을 남긴다. ApiModule에서 모든 라우트에 적용.
 * 없는 라우트 404, guard의 401·403, 500도 남는다. OPTIONS는 남기지 않는다. 본문은 남기지 않는다.
 * 저장은 응답 뒤에 하고, 실패해도 경고 로그만 남긴다
 */
@Injectable()
export class RequestLogMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RequestLogMiddleware.name);

  constructor(private readonly requestLogWriter: RequestLogWriter) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    const requestedAt = new Date();
    res.on('finish', () => {
      void this.record(req, res, requestedAt);
    });
    next();
  }

  private async record(
    req: Request,
    res: Response,
    requestedAt: Date,
  ): Promise<void> {
    try {
      await this.requestLogWriter.insert(toRow(req, res, requestedAt));
    } catch (error) {
      this.logger.warn(
        `요청 기록 저장 실패 ${req.method} ${req.path}: ${errorMessage(error)}`,
      );
    }
  }
}

const toRow = (
  req: Request,
  res: Response,
  requestedAt: Date,
): RequestLogRow => ({
  requestedAt,
  ip: req.ip?.slice(0, IP_MAX_LENGTH) ?? null,
  userId: userIdOf(req),
  method: req.method.slice(0, METHOD_MAX_LENGTH),
  url: loggedUrl(req.originalUrl).slice(0, URL_MAX_LENGTH),
  status: res.statusCode,
  durationMs: Date.now() - requestedAt.getTime(),
  userAgent: req.get('user-agent')?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
});

/**
 * 인증된 사용자 id. AuthGuard('jwt')는 AuthUser, AuthGuard('google')은 User를 req.user에 넣고(둘 다 id),
 * RefreshTokenGuard는 setRequestLogUserId로 sub를 남긴다. 비로그인이면 null
 */
const userIdOf = (req: Request): number | null => {
  const id = (req.user as { id?: unknown } | undefined)?.id;
  if (typeof id === 'number') {
    return id;
  }
  return requestUserIds.get(req) ?? null;
};

/** /auth 경로는 쿼리를 지운다 (Google 콜백의 code·state) */
const loggedUrl = (originalUrl: string): string => {
  const queryStart = originalUrl.indexOf('?');
  const path = queryStart === -1 ? originalUrl : originalUrl.slice(0, queryStart);
  const isAuth = path === '/auth' || path.startsWith('/auth/');
  return isAuth ? path : originalUrl;
};
