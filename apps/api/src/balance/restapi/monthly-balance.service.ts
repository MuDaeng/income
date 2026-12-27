import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  Currency,
  type DailyExchangeRate,
  type DailySecurity,
  groupBy,
  lastDayOfMonth,
  lastIndexOnOrBefore,
  monthsBetween,
  type PurchaseDateBalance,
  Security,
  todayInSeoul,
  toKrw,
} from '@app/common';
import { SecurityReader } from '../../security/security.reader.js';
import { isHeldOn } from '../holding.js';
import { sumDecimals } from '../money.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { DailyPriceReader } from '../../security/daily-price.reader.js';
import {
  priceLookupDate,
  tradePriceLookupDate,
} from '../../security/price-date.js';
import { ExchangeRateReader } from '../../security/exchange-rate.reader.js';
import {
  formatShares,
  multiplyShares,
  type SplitRatio,
} from '../../security/stock-split.js';
import { StockSplitReader } from '../../security/stock-split.reader.js';
import { DividendHistoryCalculator } from '../dividend-history.calculator.js';
import type {
  MonthlyBalanceItemDto,
  MonthlyBalanceMonthDto,
  MonthlyBalanceResponse,
  MonthlyBalanceTotalDto,
} from './dto/monthly-balance.dto.js';
import type { MonthlyBalanceRequest } from './dto/monthly-balance.schema.js';
import { purchaseCost, totalQuantityOn } from '../purchase-basis.js';
import { PurchaseReader } from '../purchase.reader.js';
import { realReturn } from '../return-rate.js';
import {
  isTradeSale,
  type RealizedLot,
  type RealizedSummary,
  saleOf,
  summarizeRealized,
  totalRealized,
} from '../sale.js';

/** 날짜 오름차순 행 목록에서 date(포함) 이전 가장 최근 행을 찾기 위한 최소 형태 */
interface Dated {
  date: string;
}

@Injectable()
export class MonthlyBalanceService {
  constructor(
    private readonly securityReader: SecurityReader,
    private readonly purchaseReader: PurchaseReader,
    private readonly dailyPriceReader: DailyPriceReader,
    private readonly exchangeRateReader: ExchangeRateReader,
    private readonly dividendHistoryCalculator: DividendHistoryCalculator,
    private readonly stockSplitReader: StockSplitReader,
  ) {}

  /**
   * 월말별 원금·평가금액·누적 매매손익·누적배당금과 실제 수익(배당·매도 대금 전액 재투자 기준, realReturn:
   * 실제 원금 = 원금 − 누적 매매손익 − 세후 누적배당금, 실제 수익금 = (평가금액 − 원금) + 누적 매매손익 + 누적배당금,
   * 실제 수익률 = 실제 수익금 / 실제 원금). 기준일 = 그 달 말일 (이번 달이면 오늘, Asia/Seoul).
   * accountId를 주면 그 계좌 매수분만으로 원금·평가·배당을 계산, 없으면 전체 계좌.
   * - 보유분: 매수일 <= 기준일, 미매도 또는 매도일 > 기준일. 원금은 USD면 저장된 구매 환율, 없으면 매수일(이전 최근) 환율로 환산
   * - 평가금액: 기준일(이전 최근) 종가 × 수량, USD는 기준일(이전 최근) 환율로 환산
   *   (USD 종가는 하루 전 날짜까지 = 미국 거래일 기준으로 기준일에 마감된 마지막 종가)
   *   수량은 고른 종가 날짜의 주식 수 기준으로 분할을 환산한다
   * - 누적배당금: 처음부터 기준일까지 지급된 배당금(DividendHistoryCalculator, 원화 환산 없는 건 제외)
   * - 누적 매매손익: 처음부터 기준일(당일 포함)까지 판 매매 행(출고 제외)의 매도금액 − 원금.
   *   매도가가 없으면 매도일(이전 최근) 종가로 추정, USD 매도 환율이 없으면 매도일(이전 최근) 환율
   * - 종목: 기준일 보유 종목 ∪ 기준일까지 배당을 받은 종목 ∪ 기준일까지 판 종목. 합계는 종목별 값(버림 후)을 더한다
   * 시세·환율은 마지막 기준일까지 한 번에 읽어 메모리에서 찾는다.
   */
  async getMonthlyBalance(
    authUser: AuthUser,
    input: MonthlyBalanceRequest,
  ): Promise<MonthlyBalanceResponse> {
    const { from, to, accountId } = input;
    const today = todayInSeoul();
    const months = monthsBetween(from, to).map((month) => {
      const end = lastDayOfMonth(`${month}-01`);
      return { month, date: end < today ? end : today };
    });
    const lastDate = months[months.length - 1].date;

    const userPurchases = await this.purchaseReader.findByUser(
      authUser.id,
      accountId,
    );
    const purchases = userPurchases.filter((p) => p.purchaseDate <= lastDate);

    // 처음부터 마지막 기준일까지 지급된 배당금 (이 호출이 보유 종목을 온라인 갱신함).
    // 계좌를 주면 그 계좌 매수분의 보유 수량으로만 배당을 계산.
    // 매수분은 거르기 전 목록을 넘긴다 (calculate가 직접 조회하던 것과 같은 결과, 조회는 한 번)
    const history = await this.dividendHistoryCalculator.calculate(
      authUser,
      { to: lastDate, accountId },
      userPurchases,
    );
    const dividends = history.months
      .flatMap((month) => month.items)
      .filter((item) => item.krwAmount !== null);

    const securities = await this.securityReader.findSupportedByIds([
      ...purchases.map((p) => p.securityId),
      ...dividends.map((d) => d.securityId),
    ]);

    const pricesById = securities.length
      ? groupBy(
          await this.dailyPriceReader.findUpTo(
            securities.map((s) => s.id),
            lastDate,
          ),
          (price) => price.id,
        )
      : new Map<string, DailySecurity[]>();
    const rates = securities.some((s) => s.currency === Currency.USD)
      ? await this.exchangeRateReader.findUsdUpTo(lastDate)
      : [];

    const splits = await this.stockSplitReader.findBySecurityIds(
      securities.map((s) => s.id),
    );

    // USD 매수분의 원화 원금은 기준일과 무관하므로 한 번만 계산
    const krwCostOf = new Map<PurchaseDateBalance, Decimal>();
    const securityById = new Map(securities.map((s) => [s.id, s]));
    for (const purchase of purchases) {
      const security = securityById.get(purchase.securityId);
      if (!security) {
        continue;
      }
      const cost = purchaseCost(purchase);
      if (security.currency === Currency.KRW) {
        krwCostOf.set(purchase, cost);
        continue;
      }
      const rate =
        purchase.exchangeRate ??
        latestOnOrBefore(rates, purchase.purchaseDate)?.closingRate;
      if (rate == null) {
        throw new NotFoundException(
          `${purchase.purchaseDate} 이전의 USD 환율 정보가 없습니다.`,
        );
      }
      krwCostOf.set(purchase, cost.times(rate));
    }

    // 매도 행의 매매손익도 기준일과 무관하다
    const realizedOf = new Map<PurchaseDateBalance, RealizedLot>();
    for (const purchase of purchases) {
      const security = securityById.get(purchase.securityId);
      if (!security || !isTradeSale(purchase) || purchase.saleDate > lastDate) {
        continue;
      }
      const { currency } = security;
      const sale = saleOf(
        purchase,
        splits.of(security.id),
        latestOnOrBefore(
          pricesById.get(security.id) ?? [],
          tradePriceLookupDate(currency, purchase.saleDate),
        ),
      );
      const rate =
        currency === Currency.USD
          ? (purchase.saleExchangeRate ??
            latestOnOrBefore(rates, purchase.saleDate)?.closingRate)
          : 1;
      realizedOf.set(purchase, {
        krwProfit:
          sale && rate != null
            ? sale.amount.times(rate).minus(krwCostOf.get(purchase)!)
            : null,
        estimated: sale?.estimated ?? false,
      });
    }

    const result: MonthlyBalanceMonthDto[] = months.map(({ month, date }) => {
      const items: MonthlyBalanceItemDto[] = [];
      for (const security of securities) {
        const held = purchases.filter(
          (p) => p.securityId === security.id && isHeldOn(p, date),
        );
        const paid = dividends.filter(
          (d) => d.securityId === security.id && d.paymentDate <= date,
        );
        const sold = [...realizedOf]
          .filter(
            ([p]) => p.securityId === security.id && p.saleDate! <= date,
          )
          .map(([, lot]) => lot);
        if (!held.length && !paid.length && !sold.length) {
          continue;
        }
        items.push(
          this.evaluate(security, held, paid.map((d) => d.krwAmount!), paid.map((d) => d.afterTaxKrwAmount ?? d.krwAmount!), summarizeRealized(sold), date, {
            krwCostOf,
            prices: pricesById.get(security.id) ?? [],
            rates,
            splits: splits.of(security.id),
          }),
        );
      }
      return { month, date, total: sumItems(items), items };
    });

    return { from, to, months: result };
  }

  /** 종목 하나의 기준일 값. 보유 수량이 0이면 원금·평가 0 */
  private evaluate(
    security: Security,
    held: PurchaseDateBalance[],
    paidKrw: string[],
    paidAfterTaxKrw: string[],
    realized: RealizedSummary,
    date: string,
    data: {
      krwCostOf: Map<PurchaseDateBalance, Decimal>;
      prices: DailySecurity[];
      rates: DailyExchangeRate[];
      splits: readonly SplitRatio[];
    },
  ): MonthlyBalanceItemDto {
    const { currency } = security;
    let quantity = new Decimal(0);
    let krwCost = new Decimal(0);
    for (const purchase of held) {
      krwCost = krwCost.plus(data.krwCostOf.get(purchase)!);
    }

    let krwEvaluation = new Decimal(0);
    if (held.some((purchase) => !new Decimal(purchase.amount).isZero())) {
      // USD는 하루 전(미국 거래일)까지, KRW는 장 마감(15:30) 전이면 전날까지의 종가
      const priceDate = priceLookupDate(currency, date);
      const price = latestOnOrBefore(data.prices, priceDate);
      if (!price) {
        throw new NotFoundException(
          `${security.name}의 ${priceDate} 이전 시세가 없습니다.`,
        );
      }
      quantity = totalQuantityOn(held, data.splits, price.date);
      krwEvaluation = multiplyShares(quantity, price.closingPrice);
      if (currency === Currency.USD) {
        const rate = latestOnOrBefore(data.rates, date);
        if (!rate) {
          throw new NotFoundException(`${date} 이전의 USD 환율 정보가 없습니다.`);
        }
        krwEvaluation = krwEvaluation.times(rate.closingRate);
      }
    }

    const purchaseAmount = toKrw(krwCost);
    const evaluationAmount = toKrw(krwEvaluation);
    const dividendAmount = toKrw(sumDecimals(paidKrw));
    const afterTaxDividendAmount = toKrw(sumDecimals(paidAfterTaxKrw));
    return {
      securityId: security.id,
      name: security.name,
      currency,
      quantity: formatShares(quantity, currency),
      purchaseAmount,
      evaluationAmount,
      dividendAmount,
      ...realReturn(
        purchaseAmount,
        evaluationAmount,
        dividendAmount,
        afterTaxDividendAmount,
        realized.realizedProfit,
      ),
      ...realized,
      afterTaxDividendAmount,
    };
  }
}

/** 날짜 오름차순 목록에서 date(포함) 이전 가장 최근 행 (이진 탐색) */
const latestOnOrBefore = <T extends Dated>(list: T[], date: string): T | null =>
  list[lastIndexOnOrBefore(list, date, (row) => row.date)] ?? null;

const sumItems = (items: MonthlyBalanceItemDto[]): MonthlyBalanceTotalDto => {
  const purchaseAmount = toKrw(sumDecimals(items.map((i) => i.purchaseAmount)));
  const evaluationAmount = toKrw(sumDecimals(items.map((i) => i.evaluationAmount)));
  const dividendAmount = toKrw(sumDecimals(items.map((i) => i.dividendAmount)));
  const afterTaxDividendAmount = toKrw(
    sumDecimals(items.map((i) => i.afterTaxDividendAmount)),
  );
  const realized = totalRealized(items);
  return {
    purchaseAmount,
    evaluationAmount,
    dividendAmount,
    afterTaxDividendAmount,
    ...realReturn(
      purchaseAmount,
      evaluationAmount,
      dividendAmount,
      afterTaxDividendAmount,
      realized.realizedProfit,
    ),
    ...realized,
  };
};
