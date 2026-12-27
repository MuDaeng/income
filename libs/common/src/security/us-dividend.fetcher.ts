import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { addYears, normalizeIsoDate, todayUtc } from '../base/iso-date.js';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import { MassiveClient } from '../client/massive/massive.client.js';
import type { MassiveDividend } from '../client/massive/massive.types.js';
import { Currency } from './currency.enum.js';
import { truncateByCurrency } from './currency-decimal.js';
import { DividendType } from './dividend-type.enum.js';
import { Dividend } from './dividend.entity.js';
import { Security } from './security.entity.js';
import { usdIdByMassiveTicker } from './usd-ticker-map.js';

/** 기간을 생략했을 때: 오늘 − 2년(Massive Basic 한도) ~ 오늘 + 1년(공시된 지급 예정분) */
const DEFAULT_PAST_YEARS = 2;
const DEFAULT_FUTURE_YEARS = 1;

/** 배당락일 'YYYY-MM-DD', 둘 다 포함. 생략하면 from = 오늘 − 2년, to = 오늘 + 1년 (UTC) */
export interface ImportUsDividendsInput {
  from?: string;
  to?: string;
}

export interface ImportUsDividendsResult {
  from: string;
  to: string;
  /** Massive에서 받은 배당 수 */
  fetched: number;
  /** dividend에 저장한 행 수 */
  saved: number;
  /** security에 없는 티커이거나 지급일·금액이 없어 건너뛴 수 */
  skipped: number;
}

export type UsDividendRow = Pick<
  Dividend,
  | 'id'
  | 'paymentDate'
  | 'noticeDate'
  | 'exDividendDate'
  | 'amount'
  | 'type'
  | 'special'
>;

/** Massive distribution_type 중 정기 지급이 아닌 것 (특별배당, 정기 배당에 더해 주는 추가 배당) */
const SPECIAL_DISTRIBUTION_TYPES = ['special', 'supplemental'];

/** 미국 주식 현금배당 가져오기 (batch us-daily-prices·us-dividends-backfill 잡) */
@Injectable()
export class UsDividendFetcher {
  private readonly logger = new Logger(UsDividendFetcher.name);

  constructor(
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly massiveClient: MassiveClient,
  ) {}

  /**
   * Massive Dividends를 티커 없이 배당락일 [from, to]로 한 번에 받아(next_url로 이어 받음),
   * security의 USD 종목과 티커(symbol)로 맞춘 현금배당만 dividend에 upsert한다 (PK id + paymentDate)
   */
  async importFromMassive(
    input: ImportUsDividendsInput = {},
  ): Promise<ImportUsDividendsResult> {
    const today = todayUtc();
    const from = input.from ?? addYears(today, -DEFAULT_PAST_YEARS);
    const to = input.to ?? addYears(today, DEFAULT_FUTURE_YEARS);

    const idByTicker = await usdIdByMassiveTicker(this.securityRepository);
    const dividends = await this.massiveClient.getDividends(null, from, to);
    const rows = dividends.flatMap((dividend) => {
      const id = idByTicker.get(dividend.ticker);
      return id ? fromMassiveDividend(id, dividend) : [];
    });
    await upsertInChunks(this.dividendRepository, rows, ['id', 'paymentDate']);

    this.logger.log(
      `미국 배당 ${from}~${to}: ${dividends.length}건 중 ${rows.length}건 저장`,
    );
    return {
      from,
      to,
      fetched: dividends.length,
      saved: rows.length,
      skipped: dividends.length - rows.length,
    };
  }
}

/**
 * Massive 현금배당 한 건 → dividend 행. noticeDate는 KRW와 같게 기준일(record_date), 없으면 배당락일.
 * exDividendDate는 배당락일(ex_dividend_date), 없으면 기준일 (미국은 T+1 결제라 둘이 같은 날).
 * special은 distribution_type으로 정한다. 지급일이 없거나 금액이 0 이하면 건너뛴다. 금액은 소수 6자리 버림.
 */
export const fromMassiveDividend = (
  id: string,
  dividend: MassiveDividend,
): UsDividendRow[] => {
  const paymentDate = normalizeIsoDate(dividend.pay_date);
  const exDate = normalizeIsoDate(dividend.ex_dividend_date);
  const noticeDate = normalizeIsoDate(dividend.record_date) ?? exDate;
  const cash = new Decimal(
    Number.isFinite(dividend.cash_amount) ? dividend.cash_amount : 0,
  );
  if (!paymentDate || !noticeDate || cash.lte(0)) {
    return [];
  }
  return [
    {
      id,
      paymentDate,
      noticeDate,
      exDividendDate: exDate ?? noticeDate,
      amount: truncateByCurrency(cash, Currency.USD),
      type: DividendType.MONEY,
      special: SPECIAL_DISTRIBUTION_TYPES.includes(
        dividend.distribution_type ?? '',
      ),
    },
  ];
};
