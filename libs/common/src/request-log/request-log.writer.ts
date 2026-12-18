import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { RequestLog } from './request-log.entity.js';

/** 요청 기록 한 행 (id는 DB가 채운다) */
export type RequestLogRow = Omit<RequestLog, 'id'>;

/** 요청 기록 저장(api)과 오래된 기록 삭제(batch) */
@Injectable()
export class RequestLogWriter {
  constructor(
    @InjectRepository(RequestLog)
    private readonly requestLogRepository: Repository<RequestLog>,
  ) {}

  async insert(row: RequestLogRow): Promise<void> {
    await this.requestLogRepository.insert(row);
  }

  /** requestedAt이 before보다 이전인 행을 지운다 */
  async deleteBefore(before: Date): Promise<{ deleted: number }> {
    const { affected } = await this.requestLogRepository.delete({
      requestedAt: LessThan(before),
    });
    return { deleted: affected ?? 0 };
  }
}
