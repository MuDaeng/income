import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { Dividend, DividendType } from '@app/common';

/** 저장된 배당 조회 */
@Injectable()
export class DividendReader {
  constructor(
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
  ) {}

  /** 종목들의 현금배당 중 지급일이 [from, to]인 것, 지급일·기준일순. 종목이 없으면 조회하지 않는다 */
  findCashPaidBetween(
    securityIds: string[],
    from: string,
    to: string,
  ): Promise<Dividend[]> {
    if (securityIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.dividendRepository.find({
      where: {
        id: In(securityIds),
        type: DividendType.MONEY,
        paymentDate: Between(from, to),
      },
      order: { paymentDate: 'ASC', id: 'ASC', noticeDate: 'ASC', sequence: 'ASC' },
    });
  }
}
