import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaxReserveContract } from '@app/common';
import type { ContractInput } from './tax-reserve-calculator.js';

/** 세금 적립 계약 저장 */
@Injectable()
export class TaxReserveContractWriter {
  constructor(
    @InjectRepository(TaxReserveContract)
    private readonly contractRepository: Repository<TaxReserveContract>,
  ) {}

  /**
   * (userId, year)의 계약을 지우고 contracts를 다시 넣는다. 다른 연도 계약은 그대로 둔다.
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
        contracts.map((contract) => ({
          userId,
          year,
          start: contract.start,
          end: contract.end,
          monthlyAmount: contract.monthlyAmount,
          employmentInsurance: contract.employmentInsurance,
          industrialAccidentInsurance: contract.industrialAccidentInsurance,
        })),
      );
    }
  }
}
