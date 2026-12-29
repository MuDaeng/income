import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  In,
  LessThanOrEqual,
  Repository,
} from 'typeorm';
import { dateRangeFilter } from '../base/date-range.js';
import { DailySecurity } from './daily-security.entity.js';
import { HolidayMarket } from './holiday-market.enum.js';

/** 거래일 판단에 쓰는 시장별 기준 종목 (삼성전자·애플, 거래정지 가능성이 사실상 없음) */
const CALENDAR_SECURITY_ID: Record<HolidayMarket, string> = {
  [HolidayMarket.KR]: 'KR7005930003',
  [HolidayMarket.US]: 'US0378331005',
};

/** 저장된 종목 일별 시세 조회. 받아 저장하는 일은 batch(국내·미국 전 종목)와 DailyPriceFetcher(국내 하루치 보충)가 한다 */
@Injectable()
export class DailyPriceReader {
  constructor(
    @InjectRepository(DailySecurity)
    private readonly dailySecurityRepository: Repository<DailySecurity>,
  ) {}

  /** 그날의 시세 (없으면 null) */
  findOn(id: string, date: string): Promise<DailySecurity | null> {
    return this.dailySecurityRepository.findOneBy({ id, date });
  }

  /** 가장 최근 시세 (없으면 null) */
  findLatest(id: string): Promise<DailySecurity | null> {
    return this.dailySecurityRepository.findOne({
      where: { id },
      order: { date: 'DESC' },
    });
  }

  /** date(포함) 이전 가장 최근 시세 (없으면 null) */
  findLatestOnOrBefore(id: string, date: string): Promise<DailySecurity | null> {
    return this.dailySecurityRepository.findOne({
      where: { id, date: LessThanOrEqual(date) },
      order: { date: 'DESC' },
    });
  }

  /** 종목들의 date(포함)까지 시세 전부, 날짜 오름차순 */
  findUpTo(ids: string[], date: string): Promise<DailySecurity[]> {
    return this.dailySecurityRepository.find({
      where: { id: In(ids), date: LessThanOrEqual(date) },
      order: { date: 'ASC' },
    });
  }

  /**
   * [from, to]의 거래일 'YYYY-MM-DD' 오름차순. 그 시장 기준 종목의 시세가 있는 날을 거래일로 본다
   * (PK (id, date)로 읽으므로 전 종목 DISTINCT보다 가볍다)
   */
  async findTradingDays(
    market: HolidayMarket,
    from: string,
    to: string,
  ): Promise<string[]> {
    const rows = await this.dailySecurityRepository.find({
      select: { date: true },
      where: { id: CALENDAR_SECURITY_ID[market], date: Between(from, to) },
      order: { date: 'ASC' },
    });
    return rows.map((row) => row.date);
  }

  /** 종목 하나의 [from, to] 시세, 날짜 오름차순. from·to는 생략 가능(그쪽 끝 제한 없음) */
  findBetween(
    id: string,
    from: string | null,
    to: string | null,
  ): Promise<DailySecurity[]> {
    const date = dateRangeFilter(from, to);
    return this.dailySecurityRepository.find({
      where: { id, ...(date ? { date } : {}) },
      order: { date: 'ASC' },
    });
  }
}

