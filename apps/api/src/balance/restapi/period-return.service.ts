import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  addDays,
  Currency,
  type DailyExchangeRate,
  groupBy,
  type PurchaseDateBalance,
  Security,
  todayInSeoul,
  toKrw,
  toUsd,
  truncateByCurrency,
} from '@app/common';
import { SecurityReader } from '../../security/security.reader.js';
import { isHeldOn } from '../holding.js';
import { sumDecimals } from '../money.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { DailyPriceReader } from '../../security/daily-price.reader.js';
import {
  priceLookupDate,
  usdStartLookupDate,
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
  DividendSumItemDto,
  EvaluationItemDto,
  PeriodReturnResponse,
  TotalReturnItemDto,
} from './dto/period-return.dto.js';
import type { PeriodReturnRequest } from './dto/period-return.schema.js';
import { PurchaseRateReader } from '../purchase-rate.reader.js';
import {
  purchaseCost,
  quantityOn,
  totalQuantityOn,
} from '../purchase-basis.js';
import { PurchaseReader } from '../purchase.reader.js';
import {
  dividendFundedShares,
  realReturn,
  returnRate,
} from '../return-rate.js';

@Injectable()
export class PeriodReturnService {
  constructor(
    private readonly securityReader: SecurityReader,
    private readonly purchaseReader: PurchaseReader,
    private readonly purchaseRateReader: PurchaseRateReader,
    private readonly dailyPriceReader: DailyPriceReader,
    private readonly exchangeRateReader: ExchangeRateReader,
    private readonly dividendHistoryCalculator: DividendHistoryCalculator,
    private readonly stockSplitReader: StockSplitReader,
  ) {}

  /**
   * 기간 총수익률.
   * 1. 종료일 보유분(매수일 <= to, 미매도 또는 매도일 > to)으로 종목별 수량·원금
   *    - USD 원화 원금은 매수분마다 저장된 구매 환율, 없으면 매수일(이전 최근) USD 환율로 환산
   * 2. 평가금액 = 종료일(이전 최근) 종가 × 수량, USD는 종료일(이전 최근) 환율로 원화 환산
   *    - 기준금액: 시작일 전 매수분은 시작일 전날(이전 최근) 종가 × 수량(USD는 시작일 전날 환율), 기간 중
   *      (시작일 당일 포함) 매수분은 원금. 시작일 하루의 시세 변동과 그날 매수분이 모두 기간에 들어간다
   *    - KRW 종가는 krwPriceDate()까지만 본다(15:30 전이면 오늘 시세 대신 전날 종가)
   *    - USD 종가는 하루 전 날짜까지 본다(시세는 미국 거래일 날짜로 저장되고 한국 다음 날 새벽에 마감)
   *    - 수량은 시작·종료 각각 고른 종가 날짜의 주식 수 기준으로 분할을 환산한다. 원금은 분할과 무관하다
   * 3. 기간 배당금 = DividendHistoryCalculator 결과(지급일이 [from, to])를 종목별로 합산.
   *    같은 결과에서 처음(첫 매수일)부터 to까지 세후 배당 누계도 종목별로 모아 원금 대비 배당금·실제 원금 비율을 낸다
   * 4. 종목 = 종료일 보유 종목 ∪ 기간 중 배당 받은 종목. 실제 수익(배당 전액 재투자 기준, realReturn):
   *    실제 원금 = 기준금액 − 배당금, 실제 수익금 = (평가금액 − 기준금액) + 배당금, 실제 수익률 = 실제 수익금 / 실제 원금.
   *    세후도 같은 식에 세후 배당금을 쓴다
   * 합계는 응답에 보이는 종목별 값(버림 후)을 더한다.
   * accountId를 주면 그 계좌 매수분만으로 원금·평가·배당을 계산, 없으면 전체 계좌.
   * from을 생략하면 처음부터(모든 매수분의 기준금액 = 원금, 배당은 처음부터), to를 생략하면 오늘(Asia/Seoul).
   * 응답의 from·to는 실제 적용한 값 (from 생략이면 null).
   */
  async getPeriodReturn(
    authUser: AuthUser,
    input: PeriodReturnRequest,
  ): Promise<PeriodReturnResponse> {
    const { accountId } = input;
    const from = input.from ?? null;
    const to = input.to ?? todayInSeoul();

    // 1. 종료일 보유분 (계좌를 주면 그 계좌 매수분만)
    const purchases = await this.purchaseReader.findByUser(
      authUser.id,
      accountId,
    );
    const heldBySecurity = groupBy(
      purchases.filter((purchase) => isHeldOn(purchase, to)),
      (purchase) => purchase.securityId,
    );

    // 3. 처음(첫 매수일)부터 종료일까지 배당금을 한 번에 읽어 기간 배당금(지급일 >= 시작일)과
    //    종목별 세후 배당 누계로 나눈다 (계좌를 주면 그 계좌 보유 수량 기준)
    //    (매수분은 위에서 읽은 것을 넘겨 같은 조회를 다시 하지 않는다)
    const history = await this.dividendHistoryCalculator.calculate(
      authUser,
      { to, accountId },
      purchases,
    );
    const paidItems = history.months.flatMap((month) => month.items);
    const cumulativeAfterTax = new Map<string, Decimal>();
    for (const item of paidItems) {
      if (item.afterTaxKrwAmount !== null) {
        cumulativeAfterTax.set(
          item.securityId,
          (cumulativeAfterTax.get(item.securityId) ?? new Decimal(0)).plus(
            item.afterTaxKrwAmount,
          ),
        );
      }
    }
    const dividends = new Map<
      string,
      { usd: Decimal; krw: Decimal; afterTaxUsd: Decimal; afterTaxKrw: Decimal }
    >();
    for (const item of paidItems) {
      if (from !== null && item.paymentDate < from) {
        continue;
      }
      const sum = dividends.get(item.securityId) ?? {
        usd: new Decimal(0),
        krw: new Decimal(0),
        afterTaxUsd: new Decimal(0),
        afterTaxKrw: new Decimal(0),
      };
      if (item.usdAmount !== null) {
        sum.usd = sum.usd.plus(item.usdAmount);
      }
      if (item.krwAmount !== null) {
        sum.krw = sum.krw.plus(item.krwAmount);
      }
      if (item.afterTaxUsdAmount !== null) {
        sum.afterTaxUsd = sum.afterTaxUsd.plus(item.afterTaxUsdAmount);
      }
      if (item.afterTaxKrwAmount !== null) {
        sum.afterTaxKrw = sum.afterTaxKrw.plus(item.afterTaxKrwAmount);
      }
      dividends.set(item.securityId, sum);
    }

    // 4. 대상 종목
    const targets = await this.securityReader.findSupportedByIds([
      ...heldBySecurity.keys(),
      ...dividends.keys(),
    ]);

    const hasUsd = targets.some(
      (s) => s.currency === Currency.USD && heldBySecurity.has(s.id),
    );
    const rateCache = new Map<string, DailyExchangeRate | null>();
    const endRate = hasUsd
      ? await this.exchangeRateReader.findUsdOnOrBefore(to, rateCache)
      : null;
    if (hasUsd && !endRate) {
      throw new NotFoundException('종료일 이전의 USD 환율 정보가 없습니다.');
    }

    // 시작일 전 매수한 USD 보유분이 있으면 시작일 전날(이전 최근) 환율. 없으면 그 매수분은 원금 기준
    const hasUsdBeforeFrom = targets.some(
      (s) =>
        s.currency === Currency.USD &&
        (heldBySecurity.get(s.id) ?? []).some((p) => boughtBefore(p, from)),
    );
    const startRate =
      hasUsdBeforeFrom && from !== null
        ? await this.exchangeRateReader.findUsdOnOrBefore(
            startValuationDate(from),
            rateCache,
          )
        : null;

    // 1~2. 평가
    const splits = await this.stockSplitReader.findBySecurityIds(
      targets.map((security) => security.id),
    );
    const evaluationItems: EvaluationItemDto[] = [];
    for (const security of targets) {
      evaluationItems.push(
        await this.evaluate(
          security,
          heldBySecurity.get(security.id) ?? [],
          { from, to },
          endRate,
          startRate,
          rateCache,
          splits.of(security.id),
        ),
      );
    }

    const dividendItems: DividendSumItemDto[] = targets.map((security) => {
      const sum = dividends.get(security.id);
      return {
        securityId: security.id,
        name: security.name,
        currency: security.currency,
        usdAmount:
          security.currency === Currency.USD ? toUsd(sum?.usd ?? 0) : null,
        krwAmount: toKrw(sum?.krw ?? 0),
        afterTaxUsdAmount:
          security.currency === Currency.USD
            ? toUsd(sum?.afterTaxUsd ?? 0)
            : null,
        afterTaxKrwAmount: toKrw(sum?.afterTaxKrw ?? 0),
      };
    });

    const totalItems: TotalReturnItemDto[] = evaluationItems.map((e, i) => {
      const { krwAmount: dividendAmount, afterTaxKrwAmount: afterTaxDividendAmount } =
        dividendItems[i];
      return {
        securityId: e.securityId,
        name: e.name,
        ...realReturnFields(
          {
            purchaseAmount: e.krwPurchaseAmount,
            baseAmount: e.krwBaseAmount,
            heldBaseAmount: e.krwHeldBaseAmount,
            boughtBaseAmount: e.krwBoughtBaseAmount,
            evaluationAmount: e.krwEvaluationAmount,
          },
          dividendAmount,
          afterTaxDividendAmount,
          toKrw(cumulativeAfterTax.get(e.securityId) ?? 0),
        ),
      };
    });

    // 합계
    const purchaseSum = sumDecimals(evaluationItems.map((e) => e.krwPurchaseAmount));
    const baseSum = sumDecimals(evaluationItems.map((e) => e.krwBaseAmount));
    // 종목마다 기존 보유분 = 기준금액 − 기간 중 매수분이므로 합계도 같은 식 (둘의 합 = 기준금액)
    const boughtBaseSum = sumDecimals(
      evaluationItems.map((e) => e.krwBoughtBaseAmount),
    );
    const baseSplit = {
      heldBaseAmount: toKrw(baseSum.minus(boughtBaseSum)),
      boughtBaseAmount: toKrw(boughtBaseSum),
    };
    const evaluationSum = sumDecimals(evaluationItems.map((e) => e.krwEvaluationAmount));
    const dividendKrwSum = sumDecimals(dividendItems.map((d) => d.krwAmount));
    const afterTaxDividendKrwSum = sumDecimals(
      dividendItems.map((d) => d.afterTaxKrwAmount),
    );

    return {
      from,
      to,
      exchangeRate: endRate ? new Decimal(endRate.closingRate).toString() : null,
      exchangeRateDate: endRate?.date ?? null,
      startExchangeRate: startRate
        ? new Decimal(startRate.closingRate).toString()
        : null,
      startExchangeRateDate: startRate?.date ?? null,
      evaluation: {
        items: evaluationItems,
        total: {
          purchaseAmount: toKrw(purchaseSum),
          baseAmount: toKrw(baseSum),
          ...baseSplit,
          evaluationAmount: toKrw(evaluationSum),
          profit: toKrw(evaluationSum.minus(baseSum)),
          returnRate: returnRate(baseSum, evaluationSum),
        },
      },
      dividend: {
        items: dividendItems,
        total: {
          usdAmount: toUsd(sumDecimals(dividendItems.map((d) => d.usdAmount))),
          krwAmount: toKrw(dividendKrwSum),
          afterTaxUsdAmount: toUsd(
            sumDecimals(dividendItems.map((d) => d.afterTaxUsdAmount)),
          ),
          afterTaxKrwAmount: toKrw(afterTaxDividendKrwSum),
        },
      },
      total: {
        items: totalItems,
        total: realReturnFields(
          {
            purchaseAmount: toKrw(purchaseSum),
            baseAmount: toKrw(baseSum),
            ...baseSplit,
            evaluationAmount: toKrw(evaluationSum),
          },
          toKrw(dividendKrwSum),
          toKrw(afterTaxDividendKrwSum),
          toKrw(
            sumDecimals(
              totalItems.map((item) => item.cumulativeAfterTaxDividendAmount),
            ),
          ),
        ),
      },
    };
  }

  /**
   * USD 시작 기준 종가를 찾을 마지막 날짜. 시작일 기준 가장 최근에 끝난 미국 거래일의 변동이 기간에 들어가도록
   * 그 거래일 직전까지 (주말·확정된 미국 휴장 뒤 시작일이면 한 거래일 당김, usdStartLookupDate)
   */
  private async usdStartPriceDate(id: string, from: string): Promise<string> {
    const lookupDate = priceLookupDate(Currency.USD, from);
    const session = await this.dailyPriceReader.findLatestOnOrBefore(
      id,
      lookupDate,
    );
    const latest =
      session !== null && session.date < lookupDate
        ? await this.dailyPriceReader.findLatest(id)
        : null;
    return usdStartLookupDate(
      lookupDate,
      session?.date ?? null,
      latest?.date ?? null,
    );
  }

  /**
   * 종목 하나의 종료일 보유 수량·원금·기준금액·평가금액. 보유 수량이 0이면 모두 0.
   * 기준금액: 시작일 전 매수분은 시작일 전날(이전 최근) 종가 × 수량(USD는 시작일 전날 환율),
   * 그 종가·환율이 없거나 종가가 매수일보다 앞서면(시세 누락) 원금. 기간 중(시작일 당일 포함) 매수분은 원금.
   * from이 null(처음부터)이면 모든 매수분이 원금 기준.
   */
  private async evaluate(
    security: Security,
    held: PurchaseDateBalance[],
    period: { from: string | null; to: string },
    endRate: DailyExchangeRate | null,
    startRate: DailyExchangeRate | null,
    rateCache: Map<string, DailyExchangeRate | null>,
    splits: readonly SplitRatio[],
  ): Promise<EvaluationItemDto> {
    const { currency } = security;
    const isUsd = currency === Currency.USD;
    // KRW는 장 마감(15:30) 전이면 전날까지, USD는 하루 전(미국 거래일)까지의 종가
    const priceDateOf = (date: string): string => priceLookupDate(currency, date);

    const startFrom = period.from;
    const startDaily =
      startFrom !== null && held.some((p) => boughtBefore(p, startFrom))
        ? await this.dailyPriceReader.findLatestOnOrBefore(
            security.id,
            isUsd
              ? await this.usdStartPriceDate(security.id, startFrom)
              : priceDateOf(startValuationDate(startFrom)),
          )
        : null;

    let cost = new Decimal(0);
    let krwCost = new Decimal(0);
    let baseCost = new Decimal(0);
    let krwBase = new Decimal(0);
    // 기준금액 중 기간 중(시작일 당일 포함) 매수분의 원금. 나머지는 기존 보유분(시작일 전 매수분)
    let krwBoughtBase = new Decimal(0);
    let startUsed = false;
    for (const purchase of held) {
      const lotCost = purchaseCost(purchase);
      const krwPurchaseCost = isUsd
        ? lotCost.times(
            await this.purchaseRateReader.getRate(purchase, rateCache),
          )
        : lotCost;
      cost = cost.plus(lotCost);
      krwCost = krwCost.plus(krwPurchaseCost);

      if (
        boughtBefore(purchase, period.from) &&
        startDaily !== null &&
        startDaily.date >= purchase.purchaseDate &&
        (!isUsd || startRate !== null)
      ) {
        const startValue = multiplyShares(
          quantityOn(purchase, splits, startDaily.date),
          startDaily.closingPrice,
        );
        baseCost = baseCost.plus(startValue);
        krwBase = krwBase.plus(
          isUsd ? startValue.times(startRate!.closingRate) : startValue,
        );
        startUsed = true;
      } else {
        baseCost = baseCost.plus(lotCost);
        krwBase = krwBase.plus(krwPurchaseCost);
      }
      if (!boughtBefore(purchase, period.from)) {
        krwBoughtBase = krwBoughtBase.plus(krwPurchaseCost);
      }
    }

    const base = {
      securityId: security.id,
      name: security.name,
      currency,
    };
    if (held.every((purchase) => new Decimal(purchase.amount).isZero())) {
      return {
        ...base,
        quantity: formatShares(0, currency),
        startClosingPrice: null,
        startPriceDate: null,
        closingPrice: null,
        priceDate: null,
        usdPurchaseAmount: isUsd ? toUsd(0) : null,
        usdBaseAmount: isUsd ? toUsd(0) : null,
        usdEvaluationAmount: isUsd ? toUsd(0) : null,
        krwPurchaseAmount: '0',
        krwBaseAmount: '0',
        krwHeldBaseAmount: '0',
        krwBoughtBaseAmount: '0',
        krwEvaluationAmount: '0',
        profit: '0',
        returnRate: '0.00',
      };
    }

    const daily = await this.dailyPriceReader.findLatestOnOrBefore(
      security.id,
      priceDateOf(period.to),
    );
    if (!daily) {
      throw new NotFoundException(
        `${security.name}의 ${period.to} 이전 시세가 없습니다.`,
      );
    }
    const quantity = totalQuantityOn(held, splits, daily.date);
    const evaluation = multiplyShares(quantity, daily.closingPrice);
    const krwEvaluation = isUsd
      ? evaluation.times(endRate!.closingRate)
      : evaluation;
    const krwBaseAmount = toKrw(krwBase);
    const krwBoughtBaseAmount = toKrw(krwBoughtBase);
    const krwEvaluationAmount = toKrw(krwEvaluation);
    return {
      ...base,
      quantity: formatShares(quantity, currency),
      startClosingPrice:
        startUsed && startDaily
          ? truncateByCurrency(startDaily.closingPrice, currency)
          : null,
      startPriceDate: startUsed && startDaily ? startDaily.date : null,
      closingPrice: truncateByCurrency(daily.closingPrice, currency),
      priceDate: daily.date,
      usdPurchaseAmount: isUsd ? toUsd(cost) : null,
      usdBaseAmount: isUsd ? toUsd(baseCost) : null,
      usdEvaluationAmount: isUsd ? toUsd(evaluation) : null,
      krwPurchaseAmount: toKrw(krwCost),
      krwBaseAmount,
      // 빼서 구해 두 값의 합이 krwBaseAmount와 정확히 같다 (각각 버리면 1원 어긋날 수 있음)
      krwHeldBaseAmount: toKrw(
        new Decimal(krwBaseAmount).minus(krwBoughtBaseAmount),
      ),
      krwBoughtBaseAmount,
      krwEvaluationAmount,
      profit: toKrw(new Decimal(krwEvaluationAmount).minus(krwBaseAmount)),
      returnRate: returnRate(krwBaseAmount, krwEvaluationAmount),
    };
  }
}

/**
 * 시작일 전 매수분의 기준금액을 잡는 날짜 = 시작일 전날. 그날(이전 최근) 종가·환율로 평가해
 * 시작일 하루의 시세 변동도 기간 수익에 넣는다 (시작일 당일 매수분은 원금 기준이라 함께 들어감)
 */
const startValuationDate = (from: string): string => addDays(from, -1);

/** 시작일 전에 산 매수분인지. from이 null(처음부터)이면 항상 false */
const boughtBefore = (
  purchase: Pick<PurchaseDateBalance, 'purchaseDate'>,
  from: string | null,
): boolean => from !== null && purchase.purchaseDate < from;

/**
 * 실제 수익 항목: 원금·기준금액·평가금액 + 세전/세후 기간 배당금으로 실제 원금·수익금·수익률 (realReturn),
 * 처음(첫 매수일)부터 종료일까지 세후 배당 누계로 원금 대비 배당금·실제 원금 비율 (dividendFundedShares)
 */
const realReturnFields = (
  amounts: {
    purchaseAmount: string;
    baseAmount: string;
    heldBaseAmount: string;
    boughtBaseAmount: string;
    evaluationAmount: string;
  },
  dividendAmount: string,
  afterTaxDividendAmount: string,
  cumulativeAfterTaxDividendAmount: string,
): Omit<TotalReturnItemDto, 'securityId' | 'name'> => {
  const real = realReturn(
    amounts.baseAmount,
    amounts.evaluationAmount,
    dividendAmount,
    afterTaxDividendAmount,
  );
  const afterTax = realReturn(
    amounts.baseAmount,
    amounts.evaluationAmount,
    afterTaxDividendAmount,
  );
  return {
    ...amounts,
    dividendAmount,
    principalAmount: real.principalAmount,
    profit: real.profit,
    returnRate: real.returnRate,
    afterTaxDividendAmount,
    afterTaxPrincipalAmount: afterTax.principalAmount,
    afterTaxProfit: afterTax.profit,
    afterTaxReturnRate: afterTax.returnRate,
    ...dividendFundedShares(
      amounts.purchaseAmount,
      cumulativeAfterTaxDividendAmount,
    ),
  };
};
