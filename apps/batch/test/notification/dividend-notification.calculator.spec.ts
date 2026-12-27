import type { FindManyOptions, FindOptionsWhere, Repository } from 'typeorm';
import { FindOperator } from 'typeorm';
import {
  Currency,
  Dividend,
  DividendType,
  NotificationType,
  type PurchaseDateBalance,
  type Security,
  type StockSplit,
} from '@app/common';
import {
  DividendNotificationCalculator,
  type DividendNotificationType,
} from '../../src/notification/dividend-notification.calculator.js';

/** where 한 칸이 값과 맞는지 (여기서 쓰는 연산자만) */
const matches = (condition: unknown, value: unknown): boolean => {
  if (!(condition instanceof FindOperator)) {
    return condition === value;
  }
  const operand: unknown = condition.value;
  switch (condition.type) {
    case 'in':
      return (operand as unknown[]).includes(value);
    case 'between': {
      const [from, to] = operand as [string, string];
      return (value as string) >= from && (value as string) <= to;
    }
    case 'moreThanOrEqual':
      return (value as string) >= (operand as string);
    default:
      throw new Error(`테스트에 없는 연산자: ${condition.type}`);
  }
};

const repositoryOf = <T extends object>(rows: () => T[]) => {
  const filter = (where: FindOptionsWhere<T> = {}) =>
    rows().filter((row) =>
      Object.entries(where).every(([key, condition]) =>
        matches(condition, row[key as keyof T]),
      ),
    );
  return {
    find: (options: FindManyOptions<T>) =>
      Promise.resolve(filter(options.where as FindOptionsWhere<T>)),
    findBy: (where: FindOptionsWhere<T>) => Promise.resolve(filter(where)),
  } as unknown as Repository<T>;
};

const OLD = new Date('2026-01-01T00:00:00Z');

describe('DividendNotificationCalculator', () => {
  let purchases: PurchaseDateBalance[];
  let dividends: Dividend[];
  let splits: StockSplit[];
  const securities = [
    { id: 'KR1', name: '가나전자', currency: Currency.KRW },
    { id: 'US1', name: '배당 ETF', currency: Currency.USD },
  ] as Security[];
  const calculator = new DividendNotificationCalculator(
    repositoryOf(() => purchases),
    repositoryOf(() => dividends),
    repositoryOf(() => securities),
    repositoryOf(() => splits),
  );

  const hold = (
    userId: number,
    securityId: string,
    purchaseDate = '2026-01-02',
    saleDate: string | null = null,
  ) => purchases.push({ userId, accountId: 1, securityId, purchaseDate, sequence: 1, saleDate } as PurchaseDateBalance);
  const pay = (row: Partial<Dividend>) =>
    dividends.push({
      id: 'KR1',
      type: DividendType.MONEY,
      special: false,
      noticeDate: row.exDividendDate ?? '2026-12-31',
      exDividendDate: null,
      paymentDate: '2027-01-20',
      amount: '100.000000',
      createdAt: OLD,
      ...row,
    } as Dividend);
  /** [사용자, 종목들] */
  const targets = async (
    type: DividendNotificationType,
    today: string,
    userIds = [1, 2],
  ) =>
    (await calculator.calculate(type, userIds, today)).map((target) => [
      target.userId,
      target.securities.map(({ id }) => id),
    ]);

  beforeEach(() => {
    purchases = [];
    dividends = [];
    splits = [];
  });

  describe('EX_DIVIDEND', () => {
    const ex = (today: string) => targets(NotificationType.EX_DIVIDEND, today);

    it('배당락일 전날 아침에, 동의한 사용자별로 보유 종목을 묶는다', async () => {
      hold(1, 'KR1');
      hold(1, 'KR1', '2026-02-02');
      hold(1, 'US1');
      hold(2, 'US1');
      hold(3, 'KR1');
      pay({ exDividendDate: '2026-12-29' });
      pay({ id: 'US1', exDividendDate: '2026-12-29' });

      await expect(ex('2026-12-28')).resolves.toEqual([
        [1, ['KR1', 'US1']],
        [2, ['US1']],
      ]);
      await expect(ex('2026-12-27')).resolves.toEqual([]);
      await expect(ex('2026-12-29')).resolves.toEqual([]);
    });

    it('월요일 배당락이면 금요일에만 알리고 배당락일을 돌려준다', async () => {
      hold(1, 'KR1');
      pay({ exDividendDate: '2027-01-04' });
      const calculate = (today: string) =>
        calculator.calculate(NotificationType.EX_DIVIDEND, [1], today);

      expect((await calculate('2027-01-01'))[0].exDividendDate).toBe('2027-01-04');
      await expect(calculate('2027-01-02')).resolves.toEqual([]);
      await expect(calculate('2027-01-03')).resolves.toEqual([]);
    });

    it('이미 판 종목과 주식배당은 알리지 않는다', async () => {
      hold(1, 'KR1', '2026-01-02', '2026-12-24');
      hold(2, 'US1');
      pay({ exDividendDate: '2026-12-29' });
      pay({ id: 'US1', exDividendDate: '2026-12-29', type: DividendType.STOCK });
      await expect(ex('2026-12-28')).resolves.toEqual([]);
    });
  });

  it('DIVIDEND_PAID는 지급일에, 배당락일에 권리가 있던 사람에게만 (그 뒤에 팔았어도)', async () => {
    hold(1, 'KR1', '2026-01-02', '2026-12-01');
    hold(2, 'KR1', '2026-12-10');
    pay({ exDividendDate: '2026-11-27', paymentDate: '2026-12-28' });

    await expect(targets(NotificationType.DIVIDEND_PAID, '2026-12-28')).resolves.toEqual([[1, ['KR1']]]);
    await expect(targets(NotificationType.DIVIDEND_PAID, '2026-12-29')).resolves.toEqual([]);
  });

  describe('DIVIDEND_CUT', () => {
    const TODAY = '2026-12-28';
    /** 어제 낮(한국)에 저장된 공시 */
    const NEW = new Date('2026-12-27T05:30:00Z');
    const quarters = ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15'];
    const cuts = () => targets(NotificationType.DIVIDEND_CUT, TODAY);

    beforeEach(() => {
      hold(1, 'KR1');
      for (const paymentDate of quarters) {
        pay({ paymentDate, noticeDate: paymentDate });
      }
    });

    it('새로 공시된 배당이 줄었으면 지금 보유한 사람에게', async () => {
      hold(2, 'KR1', '2026-01-02', '2026-12-01');
      pay({ paymentDate: '2027-01-15', amount: '80.000000', createdAt: NEW });
      await expect(cuts()).resolves.toEqual([[1, ['KR1']]]);
    });

    it.each([
      ['줄지 않음', { amount: '100.000000' }],
      ['특별배당', { special: true }],
      ['어제 08:30보다 먼저 저장됨', { createdAt: new Date('2026-12-26T23:29:59Z') }],
      ['오늘 08:30 뒤에 저장됨 (내일 알림)', { createdAt: new Date('2026-12-27T23:30:00Z') }],
      ['이미 지급된 과거 배당', { paymentDate: '2026-12-15' }],
    ])('알리지 않는다: %s', async (_, row) => {
      pay({ paymentDate: '2027-01-15', amount: '80.000000', createdAt: NEW, ...row });
      await expect(cuts()).resolves.toEqual([]);
    });

    it('분할로 주당 금액만 작아진 것은 감소가 아니다', async () => {
      splits.push({ id: 'KR1', effectiveDate: '2026-11-02', ratioFrom: '1', ratioTo: '2' } as StockSplit);
      pay({ paymentDate: '2027-01-15', amount: '50.000000', createdAt: NEW });
      await expect(cuts()).resolves.toEqual([]);
    });
  });

  it('동의한 사람이나 보유 종목이 없으면 비어 있다', async () => {
    pay({ exDividendDate: '2026-12-29' });
    await expect(targets(NotificationType.EX_DIVIDEND, '2026-12-28', [])).resolves.toEqual([]);
    await expect(targets(NotificationType.EX_DIVIDEND, '2026-12-28')).resolves.toEqual([]);
  });
});
