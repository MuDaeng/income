import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, MoreThanOrEqual, Repository } from 'typeorm';
import {
  addDays,
  addYears,
  convertPerShare,
  Dividend,
  dividendBasisDate,
  DividendType,
  groupBy,
  isEntitled,
  krwTradingDayBefore,
  NotificationType,
  parseKstDateTime,
  PurchaseDateBalance,
  Security,
  StockSplit,
} from '@app/common';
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
};

/** 직전 거래일이 오늘일 수 있는 배당락일의 범위 (금요일 → 다음 월요일) */
const EX_DATE_LOOKAHEAD_DAYS = 4;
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
      };
    });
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
   * 배당락일이 미래라 저장된 거래일이 없어 주말만 건너뛴다. 그 사이가 휴장일이면 휴장일 아침에 간다
   */
  private async findGoingExNext(
    securityIds: string[],
    today: string,
  ): Promise<Dividend[]> {
    const dividends = await this.dividendRepository.find({
      where: {
        id: In(securityIds),
        type: DividendType.MONEY,
        exDividendDate: Between(
          addDays(today, 1),
          addDays(today, EX_DATE_LOOKAHEAD_DAYS),
        ),
      },
    });
    return dividends.filter(
      ({ exDividendDate }) =>
        krwTradingDayBefore(exDividendDate!, 1, []) === today,
    );
  }

  /** 어제 잡 뒤로 새로 저장된 지급 예정 배당 중 줄어든 것 (특별배당 제외) */
  private async findCuts(
    securityIds: string[],
    today: string,
  ): Promise<Dividend[]> {
    const cash = { type: DividendType.MONEY, special: false };
    const from = parseKstDateTime(`${addDays(today, -1)}${ANNOUNCED_CUTOFF}`);
    const until = parseKstDateTime(`${today}${ANNOUNCED_CUTOFF}`);
    const announced = (
      await this.dividendRepository.find({
        where: {
          id: In(securityIds),
          ...cash,
          paymentDate: MoreThanOrEqual(today),
          createdAt: MoreThanOrEqual(from),
        },
      })
    ).filter(({ createdAt }) => createdAt < until);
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
    const splits = groupBy(
      await this.stockSplitRepository.findBy({ id: In(ids) }),
      ({ id }) => id,
    );
    const toRound = (dividend: Dividend): DividendRound => ({
      paymentDate: dividend.paymentDate,
      perShare: convertPerShare(
        dividend.amount,
        splits.get(dividend.id) ?? [],
        dividendBasisDate(dividend),
        today,
      ),
    });
    return announced.filter((dividend) =>
      isDividendCut(
        history
          .get(dividend.id)!
          .filter(({ paymentDate }) => paymentDate < dividend.paymentDate)
          .map(toRound),
        toRound(dividend),
      ),
    );
  }
}
