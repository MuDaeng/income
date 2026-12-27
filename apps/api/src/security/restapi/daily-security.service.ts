import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { Security, todayInSeoul, truncateByCurrency } from '@app/common';
import type { DailyPriceResponse } from './dto/daily-price.dto.js';
import { DailyPriceReader } from '../daily-price.reader.js';
import type { DailyPriceRequest } from './dto/daily-price.schema.js';
import { SecurityRefresher } from '../security.refresher.js';
import { StockSplitReader } from '../stock-split.reader.js';

@Injectable()
export class DailySecurityService {
  constructor(
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly securityRefresher: SecurityRefresher,
    private readonly dailyPriceReader: DailyPriceReader,
    private readonly stockSplitReader: StockSplitReader,
  ) {}

  /**
   * 종목 일별 시세 조회. id(ISIN)가 securityId와 같은 종목의 시세를 날짜 오름차순으로 돌려준다.
   * 종목이 없으면 404. 기간은 생략 가능. ISIN은 GET /securities(종목 검색)로 찾는다.
   * 가격은 분할을 반영하지 않은 원주가이고, 환산에 쓸 분할(오늘까지 적용된 것)을 splits로 함께 준다.
   * 읽기 전에 그 종목의 시세·배당·분할을 원천에서 갱신한다(종목별 하루 한 번, 실패해도 저장분으로 응답).
   */
  async getDailyPrices(input: DailyPriceRequest): Promise<DailyPriceResponse> {
    const from = input.from ?? null;
    const to = input.to ?? null;

    const found = await this.securityRepository.findOneBy({
      id: input.securityId,
    });
    if (!found) {
      throw new NotFoundException('종목을 찾을 수 없습니다.');
    }
    await this.securityRefresher.refresh(found);
    const { id, symbol, name, currency } = found;
    const security = { id, symbol, name, currency };

    const rows = await this.dailyPriceReader.findBetween(security.id, from, to);
    const today = todayInSeoul();
    const splits = (
      await this.stockSplitReader.findBySecurityIds([security.id])
    ).of(security.id);
    const price = (value: string) =>
      truncateByCurrency(value, security.currency);
    return {
      security,
      from,
      // 생략하면 오늘 (조회 범위는 그대로 끝까지)
      to: to ?? today,
      prices: rows.map((row) => ({
        date: row.date,
        openingPrice: price(row.openingPrice),
        closingPrice: price(row.closingPrice),
        highestPrice: price(row.highestPrice),
        lowestPrice: price(row.lowestPrice),
      })),
      splits: splits
        .filter((split) => split.effectiveDate <= today)
        .map((split) => ({
          effectiveDate: split.effectiveDate,
          ratioFrom: new Decimal(split.ratioFrom).toString(),
          ratioTo: new Decimal(split.ratioTo).toString(),
        })),
    };
  }
}
