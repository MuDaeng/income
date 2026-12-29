import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { addDays, normalizeIsoDate, toYmd } from '../base/iso-date.js';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import { KisClient } from '../client/kis/kis.client.js';
import type { KisDividendItem } from '../client/kis/kis.types.js';
import {
  parseDecimalOrZero,
  truncateByCurrency,
  truncateRate,
} from './currency-decimal.js';
import { Currency } from './currency.enum.js';
import { DividendType } from './dividend-type.enum.js';
import { Dividend } from './dividend.entity.js';
import { krwExDividendDate } from './ex-dividend-date.js';
import { HolidayMarket } from './holiday-market.enum.js';
import type { Security } from './security.entity.js';
import type { TradingCalendar } from './trading-day.js';
import { TradingDayReader } from './trading-day.reader.js';

type DividendRow = Pick<
  Dividend,
  'id' | 'paymentDate' | 'noticeDate' | 'exDividendDate' | 'amount' | 'type'
>;

/**
 * 국내(KRW) 종목 하나의 배당을 KIS 예탁원 배당일정(6자리 symbol, 기간은 기준일)에서 받아 dividend에 upsert한다.
 * 배당락일은 KIS가 주지 않아 저장된 거래일·휴장일로 계산. 언제 부를지(하루 한 번)는 DomesticDividendRefresher가 정한다.
 * USD 배당은 batch us-daily-prices 잡(UsDividendFetcher, Massive 전 종목)이 받는다
 */
@Injectable()
export class DividendFetcher {
  constructor(
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
    private readonly kisClient: KisClient,
    private readonly tradingDayReader: TradingDayReader,
  ) {}

  /** [from, to] 배당을 저장하고 { 받은 건수, 저장한 행 수 }를 돌려준다. KRW 외 통화는 0 */
  async fetchAndSave(
    security: Security,
    from: string,
    to: string,
  ): Promise<{ fetched: number; saved: number }> {
    if (security.currency !== Currency.KRW) {
      return { fetched: 0, saved: 0 };
    }
    const { fetched, rows } = await this.fetchKrwDividends(security, from, to);
    if (rows.length > 0) {
      await upsertInChunks(this.dividendRepository, rows, ['id', 'paymentDate']);
    }
    return { fetched, saved: rows.length };
  }

  /** KIS 배당일정. 기간은 기준일. 배당락일 계산용 거래일은 기간 앞 2주부터 한 번에 읽는다 */
  private async fetchKrwDividends(security: Security, from: string, to: string) {
    const items = await this.kisClient.getDividends(
      security.symbol,
      toYmd(from),
      toYmd(to),
    );
    if (items.length === 0) {
      return { fetched: 0, rows: [] };
    }
    const calendar = await this.tradingDayReader.findCalendar(
      HolidayMarket.KR,
      addDays(from, -14),
      to,
    );
    return {
      fetched: items.length,
      rows: items.flatMap((item) => fromKisItem(security.id, item, calendar)),
    };
  }
}

/**
 * KIS 배당일정 한 행 → dividend 행(현금·주식 각각). noticeDate는 기준일, exDividendDate는 거래일로 계산한 배당락일.
 * 지급일이 아직 정해지지 않은 행은 PK(id, paymentDate)를 만들 수 없어 건너뛴다 (다음 날 조회 때 채워짐).
 */
const fromKisItem = (
  id: string,
  item: KisDividendItem,
  calendar: TradingCalendar,
): DividendRow[] => {
  const rows: DividendRow[] = [];
  const noticeDate = normalizeIsoDate(item.record_date);
  if (!noticeDate) {
    return rows;
  }
  const exDividendDate = krwExDividendDate(noticeDate, calendar);
  const cash = parseDecimalOrZero(item.per_sto_divi_amt);
  const cashPayDate = normalizeIsoDate(item.divi_pay_dt);
  if (cashPayDate && cash.gt(0)) {
    rows.push({
      id,
      paymentDate: cashPayDate,
      noticeDate,
      exDividendDate,
      amount: truncateByCurrency(cash, Currency.KRW),
      type: DividendType.MONEY,
    });
  }
  const stockRate = parseDecimalOrZero(item.stk_divi_rate);
  const stockPayDate = normalizeIsoDate(item.stk_div_pay_dt);
  if (stockPayDate && stockRate.gt(0)) {
    rows.push({
      id,
      paymentDate: stockPayDate,
      noticeDate,
      exDividendDate,
      // 주식배당률(%), 소수 6자리 버림
      amount: truncateRate(stockRate),
      type: DividendType.STOCK,
    });
  }
  return rows;
};
