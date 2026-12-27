import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Currency,
  type DailyExchangeRate,
  type PurchaseDateBalance,
  truncateRate,
} from '@app/common';
import { ExchangeRateReader } from '../security/exchange-rate.reader.js';

/** USD 매수분의 구매 환율(KRW per USD) */
@Injectable()
export class PurchaseRateReader {
  constructor(private readonly exchangeRateReader: ExchangeRateReader) {}

  /**
   * 저장된 구매 환율, 없으면 매수일(포함) 이전 가장 최근 USD 환율. 둘 다 없으면 404.
   * cache는 매수일별 환율 캐시(한 요청 안에서 같은 날짜를 한 번만 조회)
   */
  async getRate(
    purchase: PurchaseDateBalance,
    cache: Map<string, DailyExchangeRate | null>,
  ): Promise<string> {
    const rate = await this.findRate(purchase, cache);
    if (rate === null) {
      throw new NotFoundException(
        `${purchase.purchaseDate} 이전의 USD 환율 정보가 없습니다.`,
      );
    }
    return rate;
  }

  /** getRate와 같지만 둘 다 없으면 null */
  async findRate(
    purchase: PurchaseDateBalance,
    cache: Map<string, DailyExchangeRate | null>,
  ): Promise<string | null> {
    return (
      purchase.exchangeRate ??
      (
        await this.exchangeRateReader.findUsdOnOrBefore(
          purchase.purchaseDate,
          cache,
        )
      )?.closingRate ??
      null
    );
  }

  /**
   * 매수 행에 저장할 구매 환율: KRW 종목은 null, 그 외는 입력값 → 없으면 date(포함) 이전 최근 USD 환율
   * → 그것도 없으면 null (등록은 그대로 진행). 소수 6자리 버림
   */
  async resolveForSave(
    currency: Currency,
    input: string | null | undefined,
    date: string,
  ): Promise<string | null> {
    if (currency === Currency.KRW) {
      return null;
    }
    const rate =
      input ?? (await this.exchangeRateReader.findUsdOnOrBefore(date))?.closingRate;
    return rate ? truncateRate(rate) : null;
  }
}
