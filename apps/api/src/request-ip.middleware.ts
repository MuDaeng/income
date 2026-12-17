import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { runWithRequestIp } from '@app/common';

/**
 * 요청마다 클라이언트 IP(req.ip, main.ts의 trust proxy로 Nginx 뒤 실제 IP)를 요청 컨텍스트에 둔다.
 * RequestIpSubscriber가 이 값을 BaseTimeEntity의 createdIp·updatedIp에 넣는다. ApiModule에서 모든 라우트에 적용
 */
@Injectable()
export class RequestIpMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    runWithRequestIp(req.ip ?? null, next);
  }
}
