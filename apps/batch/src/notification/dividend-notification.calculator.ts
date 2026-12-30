import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, MoreThanOrEqual, Repository } from 'typeorm';
import {
  Account,
  addDays,
  addYears,
  convertPerShare,
  Currency,
  Dividend,
  dividendBasisDate,
  dividendPayout,
  DividendType,
  entitledShares,
  ExchangeRateReader,
  groupBy,
  HolidayMarket,
  isEntitled,
  isTaxedAccount,
  isTaxFree,
  mergeSamePaymentDate,
  NotificationType,
  parseKstDateTime,
  PurchaseDateBalance,
  SearchType,
  Security,
  SecuritySearch,
  StockSplit,
  TaxFreeDividendReader,
  tradingDayBefore,
  TradingDayReader,
} from '@app/common';
import { type DividendAmount, sumPayouts } from './dividend-amount.js';
import { type DividendRound, isDividendCut } from './dividend-cut.js';

export type DividendNotificationType =
  | NotificationType.EX_DIVIDEND
  | NotificationType.DIVIDEND_PAID
  | NotificationType.DIVIDEND_CUT;

/** 사용자 한 명에게 알릴 종목들 (이름순, 1개 이상) */
export type DividendNotificationTarget = {
  userId: number;
  securities: Security[];
  /** 배당락일 (EX_DIVIDEND만) */
  exDividendDate: string | null;
  /** 이 종목들의 배당으로 받을 세후 합계 (DIVIDEND_CUT은 null) */
  amount: DividendAmount | null;
};

/** 직전 거래일이 오늘일 수 있는 배당락일의 범위. 주말과 이어진 추석 연휴가 껴도 들어간다 */
const EX_DATE_LOOKAHEAD_DAYS = 14;
/** 배당 감소를 판단할 때 읽는 지난 배당 */
const HISTORY_YEARS = 3;
/** DIVIDEND_CUT은 어제 이 시각부터 오늘 이 시각 전까지 저장된 배당을 새 공시로 본다 (잡 시각과 같게) */
const ANNOUNCED_CUTOFF = 'T08:30:00';

/** 오늘(한국 날짜) 알릴 배당을 보유 종목 기준으로 찾는다. 저장된 현금배당만 쓴다 */
@Injectable()
export class DividendNotificationCalculator {
  constructor(
    @InjectRepository(PurchaseDateBalance)
    private readonly purchaseRepository: Repository<PurchaseDateBalance>,
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    @InjectRepository(StockSplit)
    private readonly stockSplitRepository: Repository<StockSplit>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly taxFreeDividendReader: TaxFreeDividendReader,
    private readonly exchangeRateReader: ExchangeRateReader,
    @InjectRepository(SecuritySearch)
    private readonly securitySearchRepository: Repository<SecuritySearch>,
    private readonly tradingDayReader: TradingDayReader,
  ) {}

  async calculate(
    type: DividendNotificationType,
    userIds: number[],
    today: string,
  ): Promise<DividendNotificationTarget[]> {
    if (userIds.length === 0) {
      return [];
    }
    const purchases = await this.purchaseRepository.find({
      select: {
        userId: true,
        accountId: true,
        securityId: true,
        purchaseDate: true,
        sequence: true,
        amount: true,
        basisDate: true,
        saleDate: true,
      },
      where: { userId: In(userIds) },
    });
    const dividends = groupBy(
      await this.findDividends(
        type,
        [...new Set(purchases.map(({ securityId }) => securityId))],
        today,
      ),
      ({ id }) => id,
    );
    if (dividends.size === 0) {
      return [];
    }
    const securities = await this.securityRepository.find({
      where: { id: In([...dividends.keys()]) },
      order: { name: 'ASC', id: 'ASC' },
    });

    // 배당락일·지급일은 배당을 받을 매수분이 있는 사람에게, 감소 공시는 지금 보유한 사람에게
    const concerns = (purchase: PurchaseDateBalance): boolean =>
      type === NotificationType.DIVIDEND_CUT
        ? purchase.saleDate === null
        : dividends
            .get(purchase.securityId)!
            .some((dividend) => isEntitled(purchase, dividend));
    const byUser = groupBy(
      purchases.filter(
        (purchase) => dividends.has(purchase.securityId) && concerns(purchase),
      ),
      ({ userId }) => String(userId),
    );
    const amountOf =
      type === NotificationType.DIVIDEND_CUT || byUser.size === 0
        ? () => null
        : await this.amountCalculator(
            [...byUser.values()].map(([{ userId }]) => userId),
            securities,
            dividends,
            today,
          );
    return [...byUser.values()].map((rows) => {
      const ids = new Set(rows.map(({ securityId }) => securityId));
      return {
        userId: rows[0].userId,
        securities: securities.filter(({ id }) => ids.has(id)),
        exDividendDate:
          type === NotificationType.EX_DIVIDEND
            ? [...ids]
                .flatMap((id) => dividends.get(id)!)
                .map((dividend) => dividend.exDividendDate!)
                .toSorted()[0]
            : null,
        amount: amountOf(rows),
      };
    });
  }

  /**
   * 한 사용자의 매수분으로 받을 세후 합계를 구하는 함수. 배당 내역·예상 배당과 같은 dividendPayout을 쓰고,
   * USD는 today 이전 가장 최근 환율로 환산한다. 필요한 값은 사용자·종목 전부를 한 번에 읽는다
   */
  private async amountCalculator(
    userIds: number[],
    securities: Security[],
    dividends: Map<string, Dividend[]>,
    today: string,
  ): Promise<(purchases: PurchaseDateBalance[]) => DividendAmount> {
    const ids = securities.map(({ id }) => id);
    const splits = await this.findSplits(ids);
    const taxFreeRanges = groupBy(
      await this.taxFreeDividendReader.findBySecurityIds(ids),
      ({ id }) => id,
    );
    // 계좌 id는 사용자마다 1부터라 사용자별로 묶어야 다른 사람의 계좌 종류가 섞이지 않는다
    const accounts = groupBy(
      await this.accountRepository.findBy({ userId: In(userIds) }),
      ({ userId }) => String(userId),
    );
    const usdRate = securities.some(({ currency }) => currency === Currency.USD)
      ? ((await this.exchangeRateReader.findUsdOnOrBefore(today))
          ?.closingRate ?? null)
      : null;

    return (purchases) => {
      const taxedAccountIds = new Set(
        (accounts.get(String(purchases[0].userId)) ?? [])
          .filter(({ accountType }) => isTaxedAccount(accountType))
          .map(({ id }) => id),
      );
      const payouts = securities.flatMap(({ id, currency }) => {
        const rows = purchases.filter(({ securityId }) => securityId === id);
        return dividends.get(id)!.flatMap((dividend) => {
          const payout = dividendPayout(
            entitledShares(rows, dividend, splits.get(id) ?? []),
            dividend.amount,
            currency,
            {
              taxFree: isTaxFree(
                taxFreeRanges.get(id) ?? [],
                dividend.noticeDate,
              ),
              taxedAccountIds,
            },
          );
          return payout
            ? [{ currency, afterTaxAmount: payout.afterTaxAmount }]
            : [];
        });
      });
      return sumPayouts(payouts, usdRate);
    };
  }

  private async findSplits(
    securityIds: string[],
  ): Promise<Map<string, StockSplit[]>> {
    return groupBy(
      await this.stockSplitRepository.findBy({ id: In(securityIds) }),
      ({ id }) => id,
    );
  }

  private findDividends(
    type: DividendNotificationType,
    securityIds: string[],
    today: string,
  ): Promise<Dividend[]> {
    if (securityIds.length === 0) {
      return Promise.resolve([]);
    }
    switch (type) {
      case NotificationType.EX_DIVIDEND:
        return this.findGoingExNext(securityIds, today);
      case NotificationType.DIVIDEND_PAID:
        return this.dividendRepository.find({
          where: {
            id: In(securityIds),
            type: DividendType.MONEY,
            paymentDate: today,
          },
        });
      case NotificationType.DIVIDEND_CUT:
        return this.findCuts(securityIds, today);
    }
  }

  /**
   * 오늘이 배당락일 직전 거래일(배당을 받으려면 사야 하는 마지막 날)인 배당.
   * 미국 종목도 같은 규칙이다: 미국 날짜로 오늘 열리는 장은 한국 시각 오늘 밤이라 아침 알림이 그 장보다 먼저 간다.
   * 종목이 거래되는 시장의 휴장일을 건너뛴다. 저장된 휴장일이 없으면 주말만 건너뛴다
   */
  private async findGoingExNext(
    securityIds: string[],
    today: string,
  ): Promise<Dividend[]> {
    const lastExDate = addDays(today, EX_DATE_LOOKAHEAD_DAYS);
    const dividends = await this.dividendRepository.find({
      where: {
        id: In(securityIds),
        type: DividendType.MONEY,
        exDividendDate: Between(addDays(today, 1), lastExDate),
      },
    });
    if (dividends.length === 0) {
      return [];
    }
    const usIds = new Set(
      (
        await this.securityRepository.find({
          select: { id: true },
          where: {
            id: In([...new Set(dividends.map(({ id }) => id))]),
            currency: Currency.USD,
          },
        })
      ).map(({ id }) => id),
    );
    const korea = await this.tradingDayReader.findCalendar(
      HolidayMarket.KR,
      today,
      lastExDate,
    );
    const us = await this.tradingDayReader.findCalendar(
      HolidayMarket.US,
      today,
      lastExDate,
    );
    return dividends.filter(
      ({ id, exDividendDate }) =>
        tradingDayBefore(exDividendDate!, 1, usIds.has(id) ? us : korea) ===
        today,
    );
  }

  /**
   * 어제 잡 뒤로 새로 저장된 지급 예정 배당 중 줄어든 것 (특별배당 제외).
   * 국내 종목을 그 사이에 처음 받았으면 예전에 공시된 배당까지 한꺼번에 새로 저장된 것이라 뺀다
   */
  private async findCuts(
    securityIds: string[],
    today: string,
  ): Promise<Dividend[]> {
    const cash = { type: DividendType.MONEY, special: false };
    const from = parseKstDateTime(`${addDays(today, -1)}${ANNOUNCED_CUTOFF}`);
    const until = parseKstDateTime(`${today}${ANNOUNCED_CUTOFF}`);
    const stored = (
      await this.dividendRepository.find({
        where: {
          id: In(securityIds),
          ...cash,
          paymentDate: MoreThanOrEqual(today),
          createdAt: MoreThanOrEqual(from),
        },
      })
    ).filter(({ createdAt }) => createdAt < until);
    const firstCollected = await this.findFirstCollected(
      [...new Set(stored.map(({ id }) => id))],
      from,
    );
    const announced = stored.filter(({ id }) => !firstCollected.has(id));
    if (announced.length === 0) {
      return [];
    }

    const ids = [...new Set(announced.map(({ id }) => id))];
    const history = groupBy(
      await this.dividendRepository.find({
        where: {
          id: In(ids),
          ...cash,
          paymentDate: MoreThanOrEqual(addYears(today, -HISTORY_YEARS)),
        },
        order: { paymentDate: 'ASC' },
      }),
      ({ id }) => id,
    );
    const splits = await this.findSplits(ids);
    const toRound = (dividend: Dividend): DividendRound => ({
      paymentDate: dividend.paymentDate,
      perShare: convertPerShare(
        dividend.amount,
        splits.get(dividend.id) ?? [],
        dividendBasisDate(dividend),
        today,
      ),
    });
    return announced.filter((dividend) => {
      const rounds = mergeSamePaymentDate(history.get(dividend.id)!.map(toRound));
      return isDividendCut(
        rounds.filter(({ paymentDate }) => paymentDate < dividend.paymentDate),
        rounds.find(({ paymentDate }) => paymentDate === dividend.paymentDate)!,
      );
    });
  }

  /** 국내 배당을 since 이후 처음 받은 종목 (배당 조회 기록이 그때 생김) */
  private async findFirstCollected(
    securityIds: string[],
    since: Date,
  ): Promise<Set<string>> {
    const searches =
      securityIds.length > 0
        ? await this.securitySearchRepository.findBy({
            id: In(securityIds),
            type: SearchType.INCOME,
            createdAt: MoreThanOrEqual(since),
          })
        : [];
    return new Set(searches.map(({ id }) => id));
  }
}
