import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { groupBy, TaxReserveContract } from '@app/common';
import type { ContractInput } from './tax-reserve-calculator.js';

/** 세금 적립 계약 저장. 연도별 저장 전에 있던 계약(year null)은 api 기동 때 시작 월의 연도로 채운다 */
@Injectable()
export class TaxReserveContractWriter implements OnApplicationBootstrap {
  private readonly logger = new Logger(TaxReserveContractWriter.name);

  constructor(
    @InjectRepository(TaxReserveContract)
    private readonly contractRepository: Repository<TaxReserveContract>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const filled = await this.fillMissingYears();
    if (filled > 0) {
      this.logger.log(
        `세금 적립 계약 ${filled}건의 연도를 시작 월 기준으로 채웠습니다.`,
      );
    }
  }

  /**
   * (userId, year)의 계약을 지우고 contracts를 sortOrder = 배열 순서로 다시 넣는다. 다른 연도 계약은 그대로 둔다.
   * 서비스의 @Transactional() 메서드 안에서 부른다
   */
  async replaceYear(
    userId: number,
    year: number,
    contracts: ContractInput[],
  ): Promise<void> {
    await this.contractRepository.delete({ userId, year });
    if (contracts.length > 0) {
      await this.contractRepository.insert(
        contracts.map((contract, index) => ({
          userId,
          year,
          start: contract.start,
          end: contract.end,
          monthlyAmount: contract.monthlyAmount,
          employmentInsurance: contract.employmentInsurance,
          industrialAccidentInsurance: contract.industrialAccidentInsurance,
          sortOrder: index,
        })),
      );
    }
  }

  /**
   * year가 null인 계약의 year를 start('YYYY-MM')의 연도로 채우고 채운 행 수를 돌려준다.
   * 연도를 넘는 계약(2025-10~2026-03)은 시작 연도에 속한다. 다시 실행해도 null 행이 없으면 아무것도 바꾸지 않는다
   */
  async fillMissingYears(): Promise<number> {
    const rows = await this.contractRepository.find({
      select: { id: true, start: true },
      where: { year: IsNull() },
    });
    for (const [year, group] of groupBy(rows, (row) => row.start.slice(0, 4))) {
      await this.contractRepository.update(
        { id: In(group.map((row) => row.id)), year: IsNull() },
        { year: Number(year) },
      );
    }
    return rows.length;
  }
}
