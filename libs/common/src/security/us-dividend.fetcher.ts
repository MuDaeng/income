import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { groupBy } from '../base/collection.js';
import { errorMessage } from '../base/error-message.js';
import {
  addYears,
  formatIsoDate,
  lastIndexOnOrBefore,
  normalizeIsoDate,
  todayUtc,
} from '../base/iso-date.js';
import { MassiveClient } from '../client/massive/massive.client.js';
import type { MassiveDividend } from '../client/massive/massive.types.js';
import { Currency } from './currency.enum.js';
import { truncateByCurrency } from './currency-decimal.js';
import { DividendType } from './dividend-type.enum.js';
import { type CollectedDividend, DividendWriter } from './dividend.writer.js';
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
  /** security에 없는 티커이거나, 지급일·금액·환율이 없거나, 원천이 두 번 준 같은 배당이라 건너뛴 수 */
  skipped: number;
  /** skipped 중 달러로 환산할 환율을 받지 못한 수 (저장된 값은 그대로 남는다) */
  unconverted: number;
}

/** 외화 한 단위의 달러 값, 날짜 오름차순 */
type UsdRate = { date: string; rate: number };

/** Massive distribution_type 중 정기 지급이 아닌 것 (특별배당, 정기 배당에 더해 주는 추가 배당) */
const SPECIAL_DISTRIBUTION_TYPES = ['special', 'supplemental'];

/** 미국 주식 현금배당 가져오기 (batch us-daily-prices·us-dividends-backfill 잡) */
@Injectable()
export class UsDividendFetcher {
  private readonly logger = new Logger(UsDividendFetcher.name);

  constructor(
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly massiveClient: MassiveClient,
    private readonly dividendWriter: DividendWriter,
  ) {}

  /**
   * Massive Dividends를 티커 없이 배당락일 [from, to]로 한 번에 받아(next_url로 이어 받음),
   * security의 USD 종목과 티커(symbol)로 맞춘 현금배당만 dividend에 저장한다.
   * 캐나다·유럽 회사처럼 자국 통화로 발표한 배당은 지급일(아직이면 최근) 환율로 환산한다
   */
  async importFromMassive(
    input: ImportUsDividendsInput = {},
  ): Promise<ImportUsDividendsResult> {
    const today = todayUtc();
    const from = input.from ?? addYears(today, -DEFAULT_PAST_YEARS);
    const to = input.to ?? addYears(today, DEFAULT_FUTURE_YEARS);

    const idByTicker = await usdIdByMassiveTicker(this.securityRepository);
    const dividends = await this.massiveClient.getDividends(null, from, to);
    const matched = dropRepeated(dividends).filter(({ ticker }) =>
      idByTicker.has(ticker),
    );
    const usdRates = await this.findUsdRates(matched, from, today);
    const converted = matched.flatMap((dividend) => {
      const usd = inUsd(dividend, usdRates);
      return usd ? [usd] : [];
    });
    const collected = numberSameDay(
      converted.flatMap((dividend) =>
        fromMassiveDividend(idByTicker.get(dividend.ticker)!, dividend),
      ),
    );
    const saved = await this.dividendWriter.saveCollected(collected, {
      column: 'exDividendDate',
      from,
      to,
    });

    this.logger.log(
      `미국 배당 ${from}~${to}: ${dividends.length}건 중 ${saved}건 저장`,
    );
    return {
      from,
      to,
      fetched: dividends.length,
      saved,
      skipped: dividends.length - saved,
      unconverted: matched.length - converted.length,
    };
  }

  /**
   * 배당에 나온 외화마다 [from, to]의 달러 환율. 받지 못한 통화는 빈 목록이다.
   * 일부 통화의 환율 때문에 나머지 배당까지 못 받지 않게 실패해도 던지지 않는다
   */
  private async findUsdRates(
    dividends: MassiveDividend[],
    from: string,
    to: string,
  ): Promise<Map<string, UsdRate[]>> {
    const rates = new Map<string, UsdRate[]>();
    const currencies = new Set(dividends.map(({ currency }) => currency));
    currencies.delete(Currency.USD);
    for (const currency of currencies) {
      try {
        const bars = await this.massiveClient.getDailyForexBars(
          `C:${currency}USD`,
          from,
          to,
        );
        rates.set(
          currency,
          bars.map(({ t, c }) => ({ date: formatIsoDate(new Date(t)), rate: c })),
        );
      } catch (error) {
        this.logger.warn(`${currency} 배당을 환산할 환율을 받지 못함: ${errorMessage(error)}`);
      }
    }
    return rates;
  }
}

/** 달러로 환산한 배당. 환율이 없으면 null */
const inUsd = (
  dividend: MassiveDividend,
  usdRates: Map<string, UsdRate[]>,
): MassiveDividend | null => {
  if (dividend.currency === Currency.USD) {
    return dividend;
  }
  const rates = usdRates.get(dividend.currency) ?? [];
  const date = dividend.pay_date ?? dividend.ex_dividend_date ?? '';
  // 첫 환율보다 앞이면(기간 첫날이 주말) 첫 환율
  const found = rates[Math.max(lastIndexOnOrBefore(rates, date, (r) => r.date), 0)];
  return found
    ? {
        ...dividend,
        currency: Currency.USD,
        cash_amount: new Decimal(dividend.cash_amount || 0).times(found.rate).toNumber(),
      }
    : null;
};

/**
 * Massive가 같은 배당을 id만 달리해 두 번 주는 것을 하나로 줄인다. 날짜·금액이 같아도 distribution_type이 다르면
 * 나눠서 지급한 별개의 배당이다 (FCX는 정기 0.075와 변동 0.075를 한날 준다)
 */
const dropRepeated = (dividends: MassiveDividend[]): MassiveDividend[] => [
  ...new Map(
    dividends.map((dividend) => [
      [
        dividend.ticker,
        dividend.pay_date,
        dividend.record_date,
        dividend.ex_dividend_date,
        dividend.distribution_type,
        dividend.cash_amount,
        dividend.currency,
      ].join('|'),
      dividend,
    ]),
  ).values(),
];

/** 종목·지급일·기준일이 같은 배당에 순번을 붙인다. 받을 때마다 같은 번호가 되도록 정기 배당 먼저, 금액이 작은 순 */
const numberSameDay = (dividends: CollectedDividend[]): CollectedDividend[] =>
  [
    ...groupBy(
      dividends,
      ({ id, paymentDate, noticeDate }) => `${id}|${paymentDate}|${noticeDate}`,
    ).values(),
  ].flatMap((same) =>
    same
      .toSorted(
        (a, b) =>
          Number(a.special) - Number(b.special) ||
          new Decimal(a.amount).comparedTo(b.amount),
      )
      .map((dividend, index) => ({ ...dividend, sequence: index + 1 })),
  );

/**
 * Massive 현금배당 한 건 → 배당. noticeDate는 KRW와 같게 기준일(record_date), 없으면 배당락일.
 * exDividendDate는 배당락일(ex_dividend_date), 없으면 기준일 (미국은 T+1 결제라 둘이 같은 날).
 * special은 distribution_type으로 정한다. 지급일이 없으면 paymentDate null(저장되지 않음), 금액이 0 이하면 건너뛴다. 금액은 소수 6자리 버림.
 */
const fromMassiveDividend = (
  id: string,
  dividend: MassiveDividend,
): CollectedDividend[] => {
  const exDate = normalizeIsoDate(dividend.ex_dividend_date);
  const noticeDate = normalizeIsoDate(dividend.record_date) ?? exDate;
  const cash = new Decimal(
    Number.isFinite(dividend.cash_amount) ? dividend.cash_amount : 0,
  );
  if (!noticeDate || cash.lte(0)) {
    return [];
  }
  return [
    {
      id,
      paymentDate: normalizeIsoDate(dividend.pay_date),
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
