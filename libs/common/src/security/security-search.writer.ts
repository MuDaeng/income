import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { errorMessage } from '../base/error-message.js';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import type { SearchType } from './search-type.enum.js';
import { SecuritySearch } from './security-seacrh.entity.js';
import type { Security } from './security.entity.js';

/** 원천에서 받은 결과. 실패하면 원천의 오류 메시지 */
export type SearchOutcome =
  | { status: 'UPDATED' }
  | { status: 'FAILED'; message: string };

/** 종목·종류별 원천 조회 기록(SecuritySearch) 저장 */
@Injectable()
export class SecuritySearchWriter {
  private readonly logger = new Logger(SecuritySearchWriter.name);

  constructor(
    @InjectRepository(SecuritySearch)
    private readonly securitySearchRepository: Repository<SecuritySearch>,
  ) {}

  /**
   * run(원천에서 받아 저장하고 로그 문구를 돌려줌)이 성공하면 그 종류의 조회 기록(조회일 등)을 남긴다.
   * 실패하면 기록을 남기지 않고 오류만 로그로 남겨, 다음 갱신 때 그 종류만 다시 시도하게 한다
   */
  async saveAfter(
    security: Security,
    type: SearchType,
    record: Pick<SecuritySearch, 'lastSearchDate'> &
      Partial<Pick<SecuritySearch, 'fromDate'>>,
    run: () => Promise<string>,
  ): Promise<SearchOutcome> {
    let log: string;
    try {
      log = await run();
    } catch (error) {
      const message = errorMessage(error);
      this.logger.error(
        `${type} 갱신 실패 ${security.symbol}(${security.id}): ${message}`,
      );
      return { status: 'FAILED', message };
    }
    this.logger.log(log);
    await upsertInChunks(
      this.securitySearchRepository,
      [{ id: security.id, type, ...record }],
      ['id', 'type'],
    );
    return { status: 'UPDATED' };
  }
}
