import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { TaxFreeDividend } from './tax-free-dividend.entity.js';

/** 관리자가 지정한 비과세 배당(감액배당) 기간 조회 */
@Injectable()
export class TaxFreeDividendReader {
  constructor(
    @InjectRepository(TaxFreeDividend)
    private readonly taxFreeDividendRepository: Repository<TaxFreeDividend>,
  ) {}

  /** 종목들의 비과세 배당 기준일 기간 (없으면 빈 배열) */
  findBySecurityIds(securityIds: string[]): Promise<TaxFreeDividend[]> {
    if (securityIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.taxFreeDividendRepository.find({
      where: { id: In(securityIds) },
    });
  }
}
