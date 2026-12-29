import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { addYears, todayInSeoul } from '../base/iso-date.js';
import { Currency } from './currency.enum.js';
import { DividendFetcher } from './dividend.fetcher.js';
import { SearchType } from './search-type.enum.js';
import { SecuritySearch } from './security-seacrh.entity.js';
import {
  type SearchOutcome,
  SecuritySearchWriter,
} from './security-search.writer.js';
import type { Security } from './security.entity.js';
import { StockSplitFetcher } from './stock-split.fetcher.js';

/** 국내(KRW) 배당·분할을 받는 시작일 (KIS 예탁원 배당일정은 2000년부터) */
export const KRW_DIVIDEND_START = '2000-01-01';
/** 공시된 앞으로의 배당·분할까지 받으려고 오늘 이후로도 조회 */
const DIVIDEND_FUTURE_YEARS = 1;
/** 이미 받아 둔 종목은 마지막 조회일에서 이만큼 앞부터만 다시 받는다 (지급일이 나중에 정해지거나 바뀐 기준일을 다시 받으려고) */
const DIVIDEND_LOOKBACK_YEARS = 1;

/** 종류별 갱신 결과. SKIPPED는 오늘 이미 받음 */
export type DomesticDividendOutcome = Record<
  SearchType.INCOME | SearchType.SPLIT,
  SearchOutcome | { status: 'SKIPPED' }
>;

/**
 * 국내(KRW) 종목의 배당(INCOME)과 액면분할·병합(SPLIT)을 KIS에서 종류마다 하루에 한 번 받는다.
 * api(SecurityRefresher, 조회할 때)와 batch(domestic-dividends 잡)가 함께 쓰고, 조회 기록이 SecuritySearch에 있어
 * 한쪽이 받은 날에는 다른 쪽이 다시 부르지 않는다.
 * - 처음에는 2000-01-01부터 오늘+1년까지, 받아 둔 구간(fromDate)이 이미 시작일을 덮으면 마지막 조회일 − 1년부터 받는다
 * - 종류마다 성공했을 때만 조회 기록을 남긴다. 실패는 예외 대신 결과로 돌려준다
 */
@Injectable()
export class DomesticDividendRefresher {
  constructor(
    @InjectRepository(SecuritySearch)
    private readonly securitySearchRepository: Repository<SecuritySearch>,
    private readonly dividendFetcher: DividendFetcher,
    private readonly stockSplitFetcher: StockSplitFetcher,
    private readonly securitySearchWriter: SecuritySearchWriter,
  ) {}

  /** KRW 외 통화는 받지 않는다(SKIPPED). 방금 읽은 종목의 조회 기록이 있으면 searches로 넘긴다 */
  async refresh(
    security: Security,
    searches?: SecuritySearch[],
  ): Promise<DomesticDividendOutcome> {
    const outcome: DomesticDividendOutcome = {
      [SearchType.INCOME]: { status: 'SKIPPED' },
      [SearchType.SPLIT]: { status: 'SKIPPED' },
    };
    if (security.currency !== Currency.KRW) {
      return outcome;
    }
    const today = todayInSeoul();
    const found =
      searches ??
      (await this.securitySearchRepository.findBy({ id: security.id }));
    for (const { type, name, fetcher } of [
      { type: SearchType.INCOME, name: '배당', fetcher: this.dividendFetcher },
      { type: SearchType.SPLIT, name: '분할', fetcher: this.stockSplitFetcher },
    ] as const) {
      const search = found.find((row) => row.type === type);
      if (search?.lastSearchDate === today) {
        continue;
      }
      const range = rangeOf(search, KRW_DIVIDEND_START, (last) =>
        addYears(last, -DIVIDEND_LOOKBACK_YEARS),
      );
      outcome[type] = await this.securitySearchWriter.saveAfter(
        security,
        type,
        { lastSearchDate: today, fromDate: range.fromDate },
        async () => {
          const { fetched, saved } = await fetcher.fetchAndSave(
            security,
            range.from,
            addYears(today, DIVIDEND_FUTURE_YEARS),
          );
          return `${name} 갱신 ${security.symbol}(${security.id}) ${range.from}~: ${fetched}건 중 ${saved}건 저장`;
        },
      );
    }
    return outcome;
  }
}

type FetchRange = {
  /** 이번에 받을 시작일 */
  from: string;
  /** 성공하면 남길 받아 둔 구간의 시작일 */
  fromDate: string;
};

/**
 * 받아 둔 구간(fromDate)이 start 이전부터면 최근 구간(recentFrom(lastSearchDate), start보다 앞으로는 안 감)만,
 * 아니면(처음이거나 fromDate가 없거나 더 늦으면) start부터 전부 받는다.
 * 'YYYY-MM-DD' 문자열은 사전순 = 날짜순.
 */
const rangeOf = (
  search: SecuritySearch | undefined,
  start: string,
  recentFrom: (lastSearchDate: string) => string,
): FetchRange => {
  if (search?.fromDate && search.fromDate <= start) {
    const recent = recentFrom(search.lastSearchDate);
    return {
      from: recent > start ? recent : start,
      fromDate: search.fromDate,
    };
  }
  return { from: start, fromDate: start };
};
