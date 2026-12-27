import { Injectable } from '@nestjs/common';
import type {
  Currency,
  DailyExchangeRate,
  DailySecurity,
  PurchaseDateBalance,
} from '@app/common';
import { DailyPriceReader } from '../security/daily-price.reader.js';
import { ExchangeRateReader } from '../security/exchange-rate.reader.js';
import { tradePriceLookupDate } from '../security/price-date.js';
import type { SplitRatio } from '../security/stock-split.js';
import { type Sale, saleOf } from './sale.js';

type SoldPurchase = PurchaseDateBalance & { saleDate: string };

/** 매도 행의 매도가·매도 환율 (저장값, 없으면 매도일 시세·환율) */
@Injectable()
export class SaleReader {
  constructor(
    private readonly dailyPriceReader: DailyPriceReader,
    private readonly exchangeRateReader: ExchangeRateReader,
  ) {}

  /**
   * 매도가·매도금액. 저장된 매도가가 없으면 매도일(이전 최근) 종가로 추정하고, 종가도 없으면 null.
   * cache는 종목·매도일별 종가 캐시(한 요청 안에서 같은 종가를 한 번만 조회)
   */
  async findSale(
    purchase: SoldPurchase,
    currency: Currency,
    splits: readonly SplitRatio[],
    cache: Map<string, DailySecurity | null>,
  ): Promise<Sale | null> {
    if (purchase.salePrice != null) {
      return saleOf(purchase, splits, null);
    }
    const { securityId, saleDate } = purchase;
    const key = `${securityId}|${saleDate}`;
    let close = cache.get(key);
    if (close === undefined) {
      close = await this.dailyPriceReader.findLatestOnOrBefore(
        securityId,
        tradePriceLookupDate(currency, saleDate),
      );
      cache.set(key, close);
    }
    return saleOf(purchase, splits, close);
  }

  /** USD 매도 환율과 기준일. 저장값(기준일 null), 없으면 매도일(이전 최근) USD 환율. 둘 다 없으면 null */
  async findUsdRate(
    purchase: SoldPurchase,
    cache: Map<string, DailyExchangeRate | null>,
  ): Promise<{ rate: string; date: string | null } | null> {
    if (purchase.saleExchangeRate != null) {
      return { rate: purchase.saleExchangeRate, date: null };
    }
    const daily = await this.exchangeRateReader.findUsdOnOrBefore(
      purchase.saleDate,
      cache,
    );
    return daily ? { rate: daily.closingRate, date: daily.date } : null;
  }
}
