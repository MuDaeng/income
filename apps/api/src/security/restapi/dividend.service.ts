import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import {
  convertPerShare,
  Dividend,
  dividendBasisDate,
  DividendType,
  Security,
  todayInSeoul,
  truncateByCurrency,
} from '@app/common';
import type { MonthlyDividendResponse } from './dto/monthly-dividend.dto.js';
import type { MonthlyDividendRequest } from './dto/monthly-dividend.schema.js';
import { SecurityRefresher } from '../security.refresher.js';
import { formatShares } from '../stock-split.js';
import { StockSplitReader } from '../stock-split.reader.js';

/** 저장된 배당을 읽어 조회 API 응답을 만든다. 원천에서 받아 저장하는 일은 DividendFetcher가 한다 */
@Injectable()
export class DividendService {
  constructor(
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly securityRefresher: SecurityRefresher,
    private readonly stockSplitReader: StockSplitReader,
  ) {}

  /**
   * 종목 월별 배당금 조회(로그인 불필요). 현금배당(MONEY)의 1주당 금액을 지급월(paymentDate)별로 합산해
   * 월 오름차순으로 돌려준다. adjustedAmount는 배당락일 기준 금액을 오늘 주식 수 기준으로 환산한 합이다. 종목이 없으면 404.
   * 읽기 전에 그 종목을 온라인으로 갱신한다(종목별 하루 한 번, 실패해도 저장분으로 응답).
   */
  async getMonthlyDividends(
    input: MonthlyDividendRequest,
  ): Promise<MonthlyDividendResponse> {
    const found = await this.securityRepository.findOneBy({
      id: input.securityId,
    });
    if (!found) {
      throw new NotFoundException('종목을 찾을 수 없습니다.');
    }
    await this.securityRefresher.refresh(found);
    const { id, symbol, name, currency } = found;

    const rows = await this.dividendRepository.find({
      where: { id, type: DividendType.MONEY },
      order: { paymentDate: 'ASC' },
    });

    const splits = (await this.stockSplitReader.findBySecurityIds([id])).of(id);
    const today = todayInSeoul();
    const byMonth = new Map<
      string,
      { sum: Decimal; adjustedSum: Decimal; dates: Set<string> }
    >();
    for (const row of rows) {
      const month = row.paymentDate.slice(0, 7);
      const entry = byMonth.get(month) ?? {
        sum: new Decimal(0),
        adjustedSum: new Decimal(0),
        dates: new Set<string>(),
      };
      // 행마다 통화별로 버린 뒤 더한다(다른 배당 합계와 같은 규칙)
      const amount = truncateByCurrency(row.amount, currency);
      entry.sum = entry.sum.plus(amount);
      entry.adjustedSum = entry.adjustedSum.plus(
        convertPerShare(amount, splits, dividendBasisDate(row), today),
      );
      entry.dates.add(row.paymentDate);
      byMonth.set(month, entry);
    }

    return {
      security: { id, symbol, name, currency },
      months: [...byMonth.entries()].map(([month, { sum, adjustedSum, dates }]) => ({
        month,
        amount: truncateByCurrency(sum, currency),
        adjustedAmount: formatShares(adjustedSum, currency),
        // 한날 나눠 준 배당은 한 번으로 센다
        count: dates.size,
      })),
    };
  }
}
