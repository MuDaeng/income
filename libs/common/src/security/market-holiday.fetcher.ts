import { Injectable, Logger } from '@nestjs/common';
import { errorMessage } from '../base/error-message.js';
import {
  isWeekend,
  normalizeIsoDate,
  todayIn,
  todayInSeoul,
  toYmd,
  US_EASTERN_TIME_ZONE,
} from '../base/iso-date.js';
import { KisClient } from '../client/kis/kis.client.js';
import { MassiveClient } from '../client/massive/massive.client.js';
import { HolidayMarket } from './holiday-market.enum.js';
import { MarketHolidayWriter } from './market-holiday.writer.js';

/** 시장 하나의 결과. to는 원천이 알려 준 마지막 날짜 */
export type MarketHolidayResult = { to: string; saved: number };

/** 휴장일로 볼 미국 거래소. 같은 날이 거래소마다 한 행씩 온다 */
const US_EXCHANGES = ['NYSE', 'NASDAQ'];

/** 앞으로의 휴장일 가져오기 (batch market-holidays 잡). 지난 휴장일을 주는 원천은 없다 */
@Injectable()
export class MarketHolidayFetcher {
  private readonly logger = new Logger(MarketHolidayFetcher.name);

  constructor(
    private readonly kisClient: KisClient,
    private readonly massiveClient: MassiveClient,
    private readonly marketHolidayWriter: MarketHolidayWriter,
  ) {}

  /** 국내(KIS)와 미국(Massive)을 따로 받는다. 한쪽이 실패해도 다른 쪽은 저장하고 마지막에 던진다 */
  async importAll(): Promise<Record<HolidayMarket, MarketHolidayResult>> {
    const results: Partial<Record<HolidayMarket, MarketHolidayResult>> = {};
    const errors: string[] = [];
    for (const [market, fetchMarket] of [
      [HolidayMarket.KR, () => this.fetchKorea()],
      [HolidayMarket.US, () => this.fetchUs()],
    ] as const) {
      try {
        results[market] = await fetchMarket();
      } catch (error) {
        errors.push(`${market} ${errorMessage(error)}`);
      }
    }
    if (errors.length > 0) {
      throw new Error(
        `휴장일 수집 실패: ${errors.join(', ')} (저장됨: ${JSON.stringify(results)})`,
      );
    }
    this.logger.log(`휴장일 저장 ${JSON.stringify(results)}`);
    return results as Record<HolidayMarket, MarketHolidayResult>;
  }

  /** 오늘부터 한 페이지(24일)만 받는다. KIS가 하루 한 번만 부르라고 안내하는 API다 */
  private async fetchKorea(): Promise<MarketHolidayResult> {
    const from = todayInSeoul();
    const days = (await this.kisClient.getMarketDays(toYmd(from))).flatMap(
      ({ bass_dt, opnd_yn }) => {
        const date = normalizeIsoDate(bass_dt);
        return date ? [{ date, closed: opnd_yn === 'N' }] : [];
      },
    );
    return this.save(HolidayMarket.KR, from, days);
  }

  private async fetchUs(): Promise<MarketHolidayResult> {
    const days = (await this.massiveClient.getUpcomingHolidays()).flatMap(
      ({ date, exchange, status }) =>
        US_EXCHANGES.includes(exchange)
          ? [{ date, closed: status === 'closed' }]
          : [],
    );
    return this.save(HolidayMarket.US, todayIn(US_EASTERN_TIME_ZONE), days);
  }

  /** 하루도 받지 못했으면 응답 형식이 바뀐 것으로 보고 저장된 값을 그대로 둔 채 던진다 */
  private async save(
    market: HolidayMarket,
    from: string,
    days: { date: string; closed: boolean }[],
  ): Promise<MarketHolidayResult> {
    const to = days.map(({ date }) => date).toSorted().at(-1);
    if (to === undefined) {
      throw new Error('받은 날짜가 없음');
    }
    const saved = await this.marketHolidayWriter.saveCollected(
      market,
      { from, to },
      days.filter(({ date, closed }) => closed && !isWeekend(date)).map(({ date }) => date),
    );
    return { to, saved };
  }
}
