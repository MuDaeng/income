import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RequestLog } from './request-log.entity.js';
import { RequestLogWriter } from './request-log.writer.js';

/** API 요청 기록(request_log). api는 기록 미들웨어에, batch는 90일 정리 잡에 쓴다 */
@Module({
  imports: [TypeOrmModule.forFeature([RequestLog])],
  providers: [RequestLogWriter],
  exports: [RequestLogWriter],
})
export class RequestLogModule {}
