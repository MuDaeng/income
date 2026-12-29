import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Currency,
  DailyPriceReader,
  DomesticDividendRefresher,
  SearchType,
  type Security,
  SecuritySearch,
  SecuritySearchWriter,
} from '@app/common';
import { DailyPriceFetcher } from './daily-price.fetcher.js';
import { krwPriceDate, usdPriceDate } from './price-date.js';

/**
 * 조회 API에서 종목 데이터를 온라인으로 갱신한다 (KIS만 부른다).
 * 조회일과 받아 둔 구간의 시작일은 security_search에 (종목, 종류)마다 따로 남긴다.
 * - INCOME(배당)·SPLIT(액면분할·병합): KRW만, 하루에 한 번. 규칙은 DomesticDividendRefresher(batch domestic-dividends 잡과 같이 씀).
 *   USD 배당·분할은 batch us-daily-prices 잡(Massive)이 받는다.
 * - PRICE(일별 시세): KRW·USD, 하루치. 채울 날짜는 KRW = krwPriceDate(한국 15:30 전이면 어제, 이후 오늘),
 *   USD = usdPriceDate(미국 동부 16:30 전이면 그쪽 어제, 이후 그쪽 오늘 = 마지막으로 끝난 미국 거래일).
 *   그 시세가 daily_security에 없을 때만 KIS로 받는다. 그 날짜로 이미 조회했으면(lastSearchDate) 휴장일이라도 다시 부르지 않는다.
 *   전 종목 시세는 batch의 domestic-daily-prices 잡(data.go.kr)·us-daily-prices 잡(Massive)이 받고,
 *   여기서는 batch 전에 비는 날만 채운다 (예: Massive는 미국 시세를 한국 14:30 배치에서야 주지만 KIS는 장 마감 직후부터 준다).
 * - 종류마다 성공했을 때만 그 종류의 lastSearchDate를 남긴다. 실패는 로그만 남기고 예외를 던지지 않아
 *   호출한 API는 저장분으로 응답하고, 다음 조회 때 그 종류만 다시 시도한다.
 * - 같은 종목의 갱신이 이미 진행 중이면 새로 부르지 않고 그 갱신을 함께 기다린다(inFlight).
 */
@Injectable()
export class SecurityRefresher {
  /**
   * 종목별 진행 중인 갱신. 여러 조회 API가 동시에 같은 종목을 갱신하면 조회 기록이 남기 전이라
   * 모두 원천을 부르게 되므로(외부 API 한도 초과), 진행 중이면 그 갱신을 함께 기다린다.
   * pm2 프로세스 하나라 메모리로 충분하다
   */
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    @InjectRepository(SecuritySearch)
    private readonly securitySearchRepository: Repository<SecuritySearch>,
    private readonly domesticDividendRefresher: DomesticDividendRefresher,
    private readonly dailyPriceFetcher: DailyPriceFetcher,
    private readonly dailyPriceReader: DailyPriceReader,
    private readonly securitySearchWriter: SecuritySearchWriter,
  ) {}

  async refresh(security: Security): Promise<void> {
    if (
      security.currency !== Currency.KRW &&
      security.currency !== Currency.USD
    ) {
      return;
    }
    const running = this.inFlight.get(security.id);
    if (running) {
      return running;
    }
    const refreshing = this.refreshNow(security).finally(() => {
      this.inFlight.delete(security.id);
    });
    this.inFlight.set(security.id, refreshing);
    return refreshing;
  }

  private async refreshNow(security: Security): Promise<void> {
    const searches = await this.securitySearchRepository.findBy({
      id: security.id,
    });
    await this.domesticDividendRefresher.refresh(security, searches);

    const priceDate =
      security.currency === Currency.KRW ? krwPriceDate() : usdPriceDate();
    const priceSearch = searches.find(({ type }) => type === SearchType.PRICE);
    if (priceSearch?.lastSearchDate === priceDate) {
      return;
    }
    const label = `${security.symbol}(${security.id})`;
    await this.securitySearchWriter.saveAfter(
      security,
      SearchType.PRICE,
      { lastSearchDate: priceDate },
      async () => {
        if (await this.dailyPriceReader.findOn(security.id, priceDate)) {
          return `시세 ${label} ${priceDate}: 이미 있음`;
        }
        const saved = await this.dailyPriceFetcher.fetchAndSave(
          security,
          priceDate,
        );
        return `시세 갱신 ${label} ${priceDate}: ${saved}건 저장`;
      },
    );
  }
}
