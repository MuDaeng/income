import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HighDividendCompany } from '@app/common';

/** 관리자가 지정한 고배당기업 조회 */
@Injectable()
export class HighDividendCompanyReader {
  constructor(
    @InjectRepository(HighDividendCompany)
    private readonly highDividendCompanyRepository: Repository<HighDividendCompany>,
  ) {}

  /** 그 해에 지급된 배당이 분리과세 대상인 종목 id */
  async findSecurityIds(year: number): Promise<Set<string>> {
    const companies = await this.highDividendCompanyRepository.find({
      select: { securityId: true },
      where: { year },
    });
    return new Set(companies.map(({ securityId }) => securityId));
  }
}
