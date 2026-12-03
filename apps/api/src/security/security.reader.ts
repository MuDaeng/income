import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { isSupportedCurrency, Security } from '@app/common';

/** 저장된 종목(Security) 조회. 종목 목록 가져오기(Toss)는 batch의 @app/common SecurityFetcher */
@Injectable()
export class SecurityReader {
  constructor(
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
  ) {}

  /** ISIN 목록의 종목 (중복 id는 한 번만, 없는 id는 빠짐). 목록이 비면 조회하지 않고 [] */
  findByIds(ids: Iterable<string>): Promise<Security[]> {
    const unique = [...new Set(ids)];
    return unique.length > 0
      ? this.securityRepository.findBy({ id: In(unique) })
      : Promise.resolve([]);
  }

  /** findByIds 중 잔고 계산이 다루는 통화(KRW·USD)의 종목만, ISIN 오름차순 */
  async findSupportedByIds(ids: Iterable<string>): Promise<Security[]> {
    return (await this.findByIds(ids))
      .filter((security) => isSupportedCurrency(security.currency))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}
