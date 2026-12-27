import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { groupBy, StockSplit } from '@app/common';

/** 종목별 분할 목록. 분할이 없는 종목은 빈 배열 */
export interface StockSplits {
  of(securityId: string): StockSplit[];
}

/** 저장된 주식 분할·병합 조회 */
@Injectable()
export class StockSplitReader {
  constructor(
    @InjectRepository(StockSplit)
    private readonly stockSplitRepository: Repository<StockSplit>,
  ) {}

  /** 종목들의 분할(예정 포함)을 한 번에 읽는다. 적용일 오름차순 */
  async findBySecurityIds(securityIds: Iterable<string>): Promise<StockSplits> {
    const ids = [...new Set(securityIds)];
    const splits = groupBy(
      ids.length > 0
        ? await this.stockSplitRepository.find({
            where: { id: In(ids) },
            order: { id: 'ASC', effectiveDate: 'ASC' },
          })
        : [],
      (split) => split.id,
    );
    return { of: (securityId) => splits.get(securityId) ?? [] };
  }
}
