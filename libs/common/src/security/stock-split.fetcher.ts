import { Injectable } from '@nestjs/common';
import { normalizeIsoDate, todayInSeoul, toYmd } from '../base/iso-date.js';
import { KisClient } from '../client/kis/kis.client.js';
import type { KisFaceValueChangeItem } from '../client/kis/kis.types.js';
import { parseDecimalOrZero, truncateRate } from './currency-decimal.js';
import { Currency } from './currency.enum.js';
import type { Security } from './security.entity.js';
import { StockSplitSource } from './stock-split-source.enum.js';
import { type StockSplitRow, StockSplitWriter } from './stock-split.writer.js';

/**
 * 국내(KRW) 종목 하나의 액면분할·병합을 KIS 예탁원 일정에서 받아 stock_split에 저장한다.
 * 언제 부를지(하루 한 번)는 DomesticDividendRefresher가 정한다. 원천에 없는 ETF 분할·무상증자는 관리자가 직접 등록한다.
 * USD 분할은 batch us-daily-prices 잡(UsStockSplitFetcher, Massive 전 종목)이 받는다
 */
@Injectable()
export class StockSplitFetcher {
  constructor(
    private readonly kisClient: KisClient,
    private readonly stockSplitWriter: StockSplitWriter,
  ) {}

  /** 기준일이 [from, to]인 분할을 저장하고 { 받은 건수, 저장한 행 수 }를 돌려준다. KRW 외 통화는 0 */
  async fetchAndSave(
    security: Security,
    from: string,
    to: string,
  ): Promise<{ fetched: number; saved: number }> {
    if (security.currency !== Currency.KRW) {
      return { fetched: 0, saved: 0 };
    }
    const items = await this.kisClient.getFaceValueChanges(
      security.symbol,
      toYmd(from),
      toYmd(to),
    );
    const saved = await this.stockSplitWriter.saveCollected(
      StockSplitSource.KIS,
      items.flatMap((item) => fromKisItem(security.id, item)),
      { today: todayInSeoul(), securityId: security.id },
    );
    return { fetched: items.length, saved };
  }
}

/**
 * KIS 액면교체 한 행 → stock_split 행. 액면가 500 → 100이면 1주가 5주(1 → 5), 500 → 2500이면 5주가 1주(5 → 1).
 * 적용일은 새 가격으로 거래를 시작하는 변경상장일. 아직 정해지지 않았거나 액면가가 0이면(무액면) 저장하지 않는다
 */
const fromKisItem = (
  id: string,
  item: KisFaceValueChangeItem,
): StockSplitRow[] => {
  const effectiveDate = normalizeIsoDate(item.list_dt);
  const before = parseDecimalOrZero(item.inter_bf_face_amt);
  const after = parseDecimalOrZero(item.inter_af_face_amt);
  if (!effectiveDate || before.lte(0) || after.lte(0) || before.eq(after)) {
    return [];
  }
  // 한쪽으로 나누어떨어지면 1 → 5처럼 줄이고, 아니면 액면가를 그대로 비율로 쓴다
  const [ratioFrom, ratioTo] = before.mod(after).isZero()
    ? [1, before.dividedBy(after)]
    : after.mod(before).isZero()
      ? [after.dividedBy(before), 1]
      : [after, before];
  return [
    {
      id,
      effectiveDate,
      ratioFrom: truncateRate(ratioFrom),
      ratioTo: truncateRate(ratioTo),
    },
  ];
};
