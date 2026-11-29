import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Currency,
  DailySecurity,
  fromYmd,
  KisClient,
  type KisDailyPriceItem,
  type KisOverseasDailyPriceItem,
  type KisOverseasExchange,
  parseKrwPrice,
  type Security,
  SecurityMarket,
  toYmd,
  truncateByCurrency,
} from '@app/common';

/** 미국 시장 → KIS 해외주식 거래소 코드. 그 밖의 시장(US_ETC·null)은 조회하지 않는다 */
const KIS_EXCHANGE: Partial<Record<SecurityMarket, KisOverseasExchange>> = {
  [SecurityMarket.NASDAQ]: 'NAS',
  [SecurityMarket.NYSE]: 'NYS',
  [SecurityMarket.AMEX]: 'AMS',
};

/**
 * 종목 하나의 하루치 일별 시세를 KIS(한국투자증권)에서 받아 daily_security에 upsert한다 (조회 API의 온라인 보충용).
 * - KRW: 국내주식기간별시세 (주식·ETF 같은 API). 전 종목 시세는 batch의 domestic-daily-prices 잡(data.go.kr)이 받는다
 * - USD: 해외주식 기간별시세 (거래소는 Security.market). 전 종목 시세는 batch의 us-daily-prices 잡(Massive)이 받는다
 */
@Injectable()
export class DailyPriceFetcher {
  constructor(
    @InjectRepository(DailySecurity)
    private readonly dailySecurityRepository: Repository<DailySecurity>,
    private readonly kisClient: KisClient,
  ) {}

  /**
   * date 하루 시세를 저장하고 저장한 행 수(0 또는 1)를 돌려준다. 휴장일이면 0.
   * KRW·USD 외 통화, 거래소를 모르는 USD 종목(market이 NYSE·NASDAQ·AMEX가 아님)도 0
   */
  async fetchAndSave(security: Security, date: string): Promise<number> {
    const ymd = toYmd(date);
    let rows: DailySecurityRow[] = [];
    if (security.currency === Currency.KRW) {
      const items = await this.kisClient.getDailyPrices(security.symbol, ymd, ymd);
      rows = items
        .filter((item) => item.stck_bsop_date === ymd)
        .map((item) => fromKrwItem(security.id, item));
    } else if (security.currency === Currency.USD) {
      const exchange = security.market ? KIS_EXCHANGE[security.market] : undefined;
      if (!exchange) {
        return 0;
      }
      const items = await this.kisClient.getOverseasDailyPrices(
        exchange,
        toKisOverseasSymbol(security.symbol),
        ymd,
      );
      rows = items
        .filter((item) => item.xymd === ymd)
        .map((item) => fromUsdItem(security.id, item));
    }
    if (rows.length > 0) {
      await this.dailySecurityRepository.upsert(rows, ['id', 'date']);
    }
    return rows.length;
  }
}

type DailySecurityRow = Pick<
  DailySecurity,
  'id' | 'date' | 'openingPrice' | 'closingPrice' | 'highestPrice' | 'lowestPrice'
>;

/** Toss 티커 → KIS 해외 티커. 클래스주의 점을 슬래시로 ('BRK.B' → 'BRK/B') */
export const toKisOverseasSymbol = (symbol: string): string =>
  symbol.replaceAll('.', '/');

/** KIS 국내 일봉 한 행 → daily_security 행 (원화 정수) */
const fromKrwItem = (id: string, item: KisDailyPriceItem): DailySecurityRow => ({
  id,
  date: fromYmd(item.stck_bsop_date),
  openingPrice: parseKrwPrice(item.stck_oprc),
  closingPrice: parseKrwPrice(item.stck_clpr),
  highestPrice: parseKrwPrice(item.stck_hgpr),
  lowestPrice: parseKrwPrice(item.stck_lwpr),
});

/** KIS 해외 일봉 한 행 → daily_security 행 (소수 6자리 버림) */
const fromUsdItem = (
  id: string,
  item: KisOverseasDailyPriceItem,
): DailySecurityRow => ({
  id,
  date: fromYmd(item.xymd),
  openingPrice: truncateByCurrency(item.open, Currency.USD),
  closingPrice: truncateByCurrency(item.clos, Currency.USD),
  highestPrice: truncateByCurrency(item.high, Currency.USD),
  lowestPrice: truncateByCurrency(item.low, Currency.USD),
});
