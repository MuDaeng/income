import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  AccountType,
  addDays,
  Currency,
  type DailyExchangeRate,
  type DailySecurity,
  ExchangeRateReader,
  groupBy,
  HolidayMarket,
  type PurchaseDateBalance,
  type SplitRatio,
  sumDecimals,
  todayInSeoul,
  toKrw,
  TradingDayReader,
  usdSettlementDate,
} from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { SecurityReader } from '../../security/security.reader.js';
import { StockSplitReader } from '../../security/stock-split.reader.js';
import { AccountReader } from '../../user/account.reader.js';
import { capitalGainsTax, type FifoSale, matchFifo } from '../capital-gains.js';
import { PurchaseReader } from '../purchase.reader.js';
import { isTradeSale } from '../sale.js';
import { SaleReader } from '../sale.reader.js';
import type {
  CapitalGainsItemDto,
  CapitalGainsResponse,
} from './dto/capital-gains.dto.js';
import type { CapitalGainsRequest } from './dto/capital-gains.schema.js';

/** 체결일에서 결제일까지 거래일을 읽는 여유. 추석처럼 긴 연휴가 껴도 넘지 않는다 */
const SETTLEMENT_LOOKAHEAD_DAYS = 14;

type SettlementDateOf = (tradeDate: string) => string;

/** 한 요청 안에서 같은 환율·종가를 한 번만 조회하기 위한 캐시 */
interface Caches {
  rates: Map<string, DailyExchangeRate | null>;
  closes: Map<string, DailySecurity | null>;
}

/** 매도 행 하나의 원화 금액. 매도가나 환율을 모르면 amounts가 null */
interface SaleGain {
  amounts: { sale: string; acquisition: string } | null;
  estimated: boolean;
}

@Injectable()
export class CapitalGainsService {
  constructor(
    private readonly accountReader: AccountReader,
    private readonly purchaseReader: PurchaseReader,
    private readonly securityReader: SecurityReader,
    private readonly stockSplitReader: StockSplitReader,
    private readonly exchangeRateReader: ExchangeRateReader,
    private readonly saleReader: SaleReader,
    private readonly tradingDayReader: TradingDayReader,
  ) {}

  /**
   * 해외주식 양도소득세 추정 (근거와 한계는 docs/api/capital-gains.md).
   * 1. 일반 계좌의 USD 종목만. 계좌·종목마다 취득분을 선입선출로 배정한다(matchFifo, 앱의 매도 처리 방식과 무관)
   * 2. 결제일(usdSettlementDate)이 year인 매매 행만. 출고 행은 취득분만 소비하고 손익에서 뺀다
   * 3. 원화 환산은 매도·매수 각각의 결제일(이전 최근) USD 환율, 없으면 그 행에 저장된 환율
   * 4. 합계 = 매도 행별 값(원 미만 버림)의 합. 기본공제·세율은 연간 합계에 한 번 적용한다
   * 수수료·제세금은 저장하지 않아 빠져 있다. 온라인 갱신은 하지 않는다
   */
  async getCapitalGains(
    authUser: AuthUser,
    input: CapitalGainsRequest,
  ): Promise<CapitalGainsResponse> {
    const year = input.year ?? Number(todayInSeoul().slice(0, 4));

    const accounts = await this.accountReader.findByUser(authUser.id);
    const normalAccountIds = new Set(
      accounts
        .filter((account) => account.accountType === AccountType.NORMAL)
        .map((account) => account.id),
    );
    const purchasesBySecurity = groupBy(
      (await this.purchaseReader.findByUser(authUser.id)).filter((purchase) =>
        normalAccountIds.has(purchase.accountId),
      ),
      (purchase) => purchase.securityId,
    );
    const securities = (
      await this.securityReader.findSupportedByIds([
        ...purchasesBySecurity.keys(),
      ])
    ).filter((security) => security.currency === Currency.USD);
    const splits = await this.stockSplitReader.findBySecurityIds(
      securities.map((security) => security.id),
    );

    const settlementDateOf = await this.settlementDates(
      securities.flatMap(({ id }) => purchasesBySecurity.get(id) ?? []),
    );
    const caches: Caches = { rates: new Map(), closes: new Map() };
    const items: CapitalGainsItemDto[] = [];
    for (const security of securities) {
      const securitySplits = splits.of(security.id);
      const byAccount = groupBy(
        purchasesBySecurity.get(security.id) ?? [],
        (purchase) => String(purchase.accountId),
      );
      const gains: SaleGain[] = [];
      for (const purchases of byAccount.values()) {
        for (const match of matchFifo(purchases, securitySplits)) {
          const gain = await this.gainOf(
            match,
            year,
            securitySplits,
            settlementDateOf,
            caches,
          );
          if (gain) {
            gains.push(gain);
          }
        }
      }
      if (gains.length) {
        items.push({
          securityId: security.id,
          symbol: security.symbol,
          name: security.name,
          ...summarize(gains),
        });
      }
    }

    const saleAmount = sumDecimals(items.map((item) => item.saleAmount));
    const acquisitionAmount = sumDecimals(
      items.map((item) => item.acquisitionAmount),
    );
    const gain = saleAmount.minus(acquisitionAmount);
    const count = (key: 'saleCount' | 'estimatedSaleCount' | 'missingSaleCount') =>
      items.reduce((sum, item) => sum + item[key], 0);
    return {
      year,
      items,
      total: {
        saleAmount: toKrw(saleAmount),
        acquisitionAmount: toKrw(acquisitionAmount),
        gain: toKrw(gain),
        ...capitalGainsTax(gain),
        saleCount: count('saleCount'),
        estimatedSaleCount: count('estimatedSaleCount'),
        missingSaleCount: count('missingSaleCount'),
      },
    };
  }

  /** 매수분들의 체결일을 결제일로 바꾸는 함수. 필요한 기간의 미국·한국 거래일을 한 번에 읽는다 */
  private async settlementDates(
    purchases: PurchaseDateBalance[],
  ): Promise<SettlementDateOf> {
    const tradeDates = purchases
      .flatMap(({ purchaseDate, saleDate }) =>
        saleDate ? [purchaseDate, saleDate] : [purchaseDate],
      )
      .toSorted();
    if (tradeDates.length === 0) {
      return (tradeDate) => tradeDate;
    }
    const from = tradeDates[0];
    const to = addDays(tradeDates.at(-1)!, SETTLEMENT_LOOKAHEAD_DAYS);
    const us = await this.tradingDayReader.findCalendar(HolidayMarket.US, from, to);
    const korea = await this.tradingDayReader.findCalendar(HolidayMarket.KR, from, to);
    return (tradeDate) => usdSettlementDate(tradeDate, us, korea);
  }

  /** 매도 행 하나의 양도가액·취득가액(원). 출고이거나 결제일이 year가 아니면 null */
  private async gainOf(
    { sale, acquisitions }: FifoSale,
    year: number,
    splits: readonly SplitRatio[],
    settlementDateOf: SettlementDateOf,
    caches: Caches,
  ): Promise<SaleGain | null> {
    if (!isTradeSale(sale)) {
      return null;
    }
    const settlementDate = settlementDateOf(sale.saleDate);
    if (Number(settlementDate.slice(0, 4)) !== year) {
      return null;
    }

    const found = await this.saleReader.findSale(
      sale,
      Currency.USD,
      splits,
      caches.closes,
    );
    const saleRate = await this.settledRate(
      settlementDate,
      sale.saleExchangeRate,
      caches,
    );
    if (!found || saleRate === null) {
      return { amounts: null, estimated: false };
    }

    let acquisition = new Decimal(0);
    for (const { purchase, cost } of acquisitions) {
      const rate = await this.settledRate(
        settlementDateOf(purchase.purchaseDate),
        purchase.exchangeRate,
        caches,
      );
      if (rate === null) {
        return { amounts: null, estimated: false };
      }
      acquisition = acquisition.plus(cost.times(rate));
    }
    return {
      amounts: {
        sale: toKrw(found.amount.times(saleRate)),
        acquisition: toKrw(acquisition),
      },
      estimated: found.estimated,
    };
  }

  /** 결제일(이전 최근) USD 환율, 없으면 그 행에 저장된 환율, 둘 다 없으면 null */
  private async settledRate(
    settlementDate: string,
    stored: string | null,
    { rates }: Caches,
  ): Promise<string | null> {
    const daily = await this.exchangeRateReader.findUsdOnOrBefore(
      settlementDate,
      rates,
    );
    return daily?.closingRate ?? stored;
  }
}

/** 종목 하나의 매도 행들을 더한다. 금액을 모르는 매도는 건수만 센다 */
const summarize = (gains: SaleGain[]) => {
  const amounts = gains.flatMap((gain) => (gain.amounts ? [gain.amounts] : []));
  const saleAmount = sumDecimals(amounts.map(({ sale }) => sale));
  const acquisitionAmount = sumDecimals(
    amounts.map(({ acquisition }) => acquisition),
  );
  return {
    saleAmount: toKrw(saleAmount),
    acquisitionAmount: toKrw(acquisitionAmount),
    gain: toKrw(saleAmount.minus(acquisitionAmount)),
    saleCount: gains.length,
    estimatedSaleCount: gains.filter(({ estimated }) => estimated).length,
    missingSaleCount: gains.length - amounts.length,
  };
};
