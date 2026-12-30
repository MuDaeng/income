import type { FindManyOptions, FindOptionsWhere, Repository } from 'typeorm';
import { FindOperator } from 'typeorm';
import {
  type Account,
  AccountType,
  Currency,
  type DailyExchangeRate,
  DailyPriceReader,
  type DailySecurity,
  Dividend,
  DividendType,
  ExchangeRateReader,
  HolidayMarket,
  type MarketHoliday,
  NotificationType,
  type PurchaseDateBalance,
  SearchType,
  type Security,
  type SecuritySearch,
  type StockSplit,
  type TaxFreeDividend,
  TaxFreeDividendReader,
  TradingDayReader,
} from '@app/common';
import { DividendHistoryCalculator } from '../../../api/src/balance/dividend-history.calculator.js';
import { PurchaseReader } from '../../../api/src/balance/purchase.reader.js';
import { SecurityReader } from '../../../api/src/security/security.reader.js';
import type { SecurityRefresher } from '../../../api/src/security/security.refresher.js';
import { StockSplitReader } from '../../../api/src/security/stock-split.reader.js';
import { AccountReader } from '../../../api/src/user/account.reader.js';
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
    case 'lessThanOrEqual':
      return (value as string) <= (operand as string);
    default:
      throw new Error(`테스트에 없는 연산자: ${condition.type}`);
  }
};

/** 조회한 저장소 이름 */
let queries: string[] = [];

const repositoryOf = <T extends object>(name: string, rows: () => T[]) => {
  const filter = (where: FindOptionsWhere<T> = {}) =>
    rows().filter((row) =>
      Object.entries(where).every(([key, condition]) =>
        matches(condition, row[key as keyof T]),
      ),
    );
  /** 실제 DB처럼 select에 없는 컬럼은 돌려주지 않는다 */
  const find = ({ where, select }: FindManyOptions<T>): T[] => {
    queries.push(name);
    return filter(where as FindOptionsWhere<T>).map((row) =>
      select
        ? (Object.fromEntries(
            Object.entries(row).filter(([key]) => key in select),
          ) as T)
        : row,
    );
  };
  return {
    find: (options: FindManyOptions<T>) => Promise.resolve(find(options)),
    findBy: (where: FindOptionsWhere<T>) => Promise.resolve(find({ where })),
    /** 행을 날짜 오름차순으로 넣고 order가 date DESC인 조회에만 쓴다 */
    findOne: (options: FindManyOptions<T>) =>
      Promise.resolve(find(options).at(-1) ?? null),
  } as unknown as Repository<T>;
};

const OLD = new Date('2026-01-01T00:00:00Z');

describe('DividendNotificationCalculator', () => {
  let purchases: PurchaseDateBalance[];
  let dividends: Dividend[];
  let splits: StockSplit[];
  let accounts: Account[];
  let taxFree: TaxFreeDividend[];
  let rates: DailyExchangeRate[];
  let searches: SecuritySearch[];
  let holidays: MarketHoliday[];
  const securities = [
    { id: 'KR1', name: '가나전자', currency: Currency.KRW },
    { id: 'US1', name: '배당 ETF', currency: Currency.USD },
  ] as Security[];
  const purchaseRepository = repositoryOf('purchases', () => purchases);
  const dividendRepository = repositoryOf('dividends', () => dividends);
  const securityRepository = repositoryOf('securities', () => securities);
  const splitRepository = repositoryOf('splits', () => splits);
  const accountRepository = repositoryOf('accounts', () => accounts);
  const taxFreeRepository = repositoryOf('taxFree', () => taxFree);
  const rateRepository = repositoryOf('rates', () => rates);
  const taxFreeDividendReader = new TaxFreeDividendReader(taxFreeRepository);
  const exchangeRateReader = new ExchangeRateReader(rateRepository);
  const calculator = new DividendNotificationCalculator(
    purchaseRepository,
    dividendRepository,
    securityRepository,
    splitRepository,
    accountRepository,
    taxFreeDividendReader,
    exchangeRateReader,
    repositoryOf('searches', () => searches),
    new TradingDayReader(
      new DailyPriceReader(repositoryOf<DailySecurity>('prices', () => [])),
      repositoryOf('holidays', () => holidays),
    ),
  );

  const hold = (
    userId: number,
    securityId: string,
    purchaseDate = '2026-01-02',
    saleDate: string | null = null,
    row: Partial<PurchaseDateBalance> = {},
  ) =>
    purchases.push({
      userId,
      accountId: 1,
      securityId,
      purchaseDate,
      sequence: 1,
      amount: '10.000000',
      basisDate: null,
      saleDate,
      ...row,
    } as PurchaseDateBalance);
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
    taxFree = [];
    // 계좌 id는 사용자마다 1부터 시작한다
    accounts = [
      { userId: 1, id: 1, accountType: AccountType.NORMAL },
      { userId: 1, id: 2, accountType: AccountType.ISA },
      { userId: 2, id: 1, accountType: AccountType.ISA },
    ] as Account[];
    rates = [
      { date: '2026-12-24', currency: Currency.USD, closingRate: '1400.500000' },
      { date: '2026-12-29', currency: Currency.USD, closingRate: '9999.000000' },
    ] as DailyExchangeRate[];
    searches = [
      { id: 'KR1', type: SearchType.INCOME, createdAt: OLD },
    ] as SecuritySearch[];
    holidays = [];
    queries = [];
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

    it.each([
      // 12-31(목)·01-01(금) 휴장: 01-04(월) 배당락의 마지막 매수일은 12-30(수)
      ['연말연시', ['2026-12-31', '2027-01-01'], '2027-01-04', '2026-12-30'],
      ['12-31 기준일 배당', ['2026-12-31', '2027-01-01'], '2026-12-29', '2026-12-28'],
      // 월~금 휴장이면 주말까지 열흘 앞
      ['긴 연휴', ['2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12'], '2027-02-15', '2027-02-05'],
    ])('배당락일 앞이 휴장이면 그 앞 거래일에만 알린다: %s', async (_, dates, exDividendDate, lastBuyDate) => {
      holidays = dates.map((date) => ({ market: HolidayMarket.KR, date })) as MarketHoliday[];
      hold(1, 'KR1');
      pay({ exDividendDate });

      await expect(ex(lastBuyDate)).resolves.toEqual([[1, ['KR1']]]);
      for (const date of dates) {
        await expect(ex(date)).resolves.toEqual([]);
      }
    });

    it('종목이 거래되는 시장의 휴장일만 건너뛴다', async () => {
      // 01-18(월)은 미국만 휴장
      holidays = [{ market: HolidayMarket.US, date: '2027-01-18' }] as MarketHoliday[];
      hold(1, 'KR1');
      hold(1, 'US1');
      pay({ exDividendDate: '2027-01-19' });
      pay({ id: 'US1', exDividendDate: '2027-01-19' });

      await expect(ex('2027-01-15')).resolves.toEqual([[1, ['US1']]]);
      await expect(ex('2027-01-18')).resolves.toEqual([[1, ['KR1']]]);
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
      const [target] = await calculator.calculate(NotificationType.DIVIDEND_CUT, [1], TODAY);
      expect(target.amount).toBeNull();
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

    it('한날 나눠 주는 배당은 합쳐서 비교한다', async () => {
      // 나눠서 공시했을 뿐 합은 그대로
      pay({ paymentDate: '2027-01-15', amount: '40.000000', createdAt: NEW });
      pay({ paymentDate: '2027-01-15', amount: '60.000000', sequence: 2, createdAt: NEW });
      await expect(cuts()).resolves.toEqual([]);
    });

    it('국내 종목을 처음 받아 과거 배당이 한꺼번에 저장됐으면 알리지 않고, 다음 공시부터 알린다', async () => {
      for (const dividend of dividends) {
        dividend.createdAt = NEW;
      }
      searches = [
        { id: 'KR1', type: SearchType.INCOME, createdAt: NEW },
      ] as SecuritySearch[];
      pay({ paymentDate: '2027-01-15', amount: '80.000000', createdAt: NEW });
      await expect(cuts()).resolves.toEqual([]);

      // 이틀 뒤 새로 공시된 회차
      pay({
        paymentDate: '2027-04-15',
        amount: '50.000000',
        createdAt: new Date('2026-12-29T05:30:00Z'),
      });
      await expect(
        targets(NotificationType.DIVIDEND_CUT, '2026-12-30'),
      ).resolves.toEqual([[1, ['KR1']]]);
    });

    it('배당 조회 기록이 없는 미국 종목은 새 공시로 알린다', async () => {
      hold(1, 'US1');
      for (const paymentDate of quarters) {
        pay({ id: 'US1', paymentDate, noticeDate: paymentDate });
      }
      pay({ id: 'US1', paymentDate: '2027-01-15', amount: '80.000000', createdAt: NEW });
      await expect(cuts()).resolves.toEqual([[1, ['US1']]]);
    });

    it('분할로 주당 금액만 작아진 것은 감소가 아니다', async () => {
      splits.push({ id: 'KR1', effectiveDate: '2026-11-02', ratioFrom: '1', ratioTo: '2' } as StockSplit);
      pay({ paymentDate: '2027-01-15', amount: '50.000000', createdAt: NEW });
      await expect(cuts()).resolves.toEqual([]);
    });
  });

  describe('받을 세후 합계', () => {
    const TODAY = '2026-12-28';
    const amounts = async (
      type: DividendNotificationType = NotificationType.DIVIDEND_PAID,
      userIds = [1, 2],
    ) =>
      (await calculator.calculate(type, userIds, TODAY)).map((target) => [
        target.userId,
        target.amount,
      ]);
    const paid = (id: string, amount: string, row: Partial<Dividend> = {}) =>
      pay({ id, amount, noticeDate: '2026-12-10', exDividendDate: '2026-12-10', paymentDate: TODAY, ...row });

    it('사용자마다 자기 수량과 자기 계좌 종류로 계산해 전 종목을 더한다', async () => {
      hold(1, 'KR1');
      hold(1, 'KR1', '2026-01-02', null, { accountId: 2, amount: '5.000000' });
      hold(1, 'US1');
      hold(2, 'KR1', '2026-01-02', null, { amount: '3.000000' });
      paid('KR1', '100.000000');
      paid('US1', '0.500000');
      await expect(amounts()).resolves.toEqual([
        // 1500 − 일반 계좌 1000 × 15.4%, 5 − 15% = 4.25달러 × 1400.5 = 5952.125
        [1, { krwAmount: '1346', usdAmount: '4.250000', usdKrwAmount: '5952' }],
        // 사용자 2의 1번 계좌는 ISA
        [2, { krwAmount: '300', usdAmount: '0.000000', usdKrwAmount: '0' }],
      ]);
    });

    it('배당락일 알림은 지금 보유한 수량을 배당락일 주식 수로 환산하고, 같은 종목의 배당 여러 건을 더한다', async () => {
      hold(1, 'KR1');
      hold(1, 'KR1', '2026-01-02', '2026-12-01');
      splits.push({ id: 'KR1', effectiveDate: '2026-06-01', ratioFrom: '1', ratioTo: '2' } as StockSplit);
      pay({ exDividendDate: '2026-12-29', amount: '100.000000' });
      pay({ exDividendDate: '2026-12-29', amount: '50.000000', paymentDate: '2027-01-21', special: true });
      await expect(amounts(NotificationType.EX_DIVIDEND, [1])).resolves.toEqual([
        // 20주: (2000 − 308) + (1000 − 154)
        [1, { krwAmount: '2538', usdAmount: '0.000000', usdKrwAmount: null }],
      ]);
      expect(queries).not.toContain('rates');
    });

    it('비과세 지정 배당은 세금이 없고, 계좌별 1센트 미만은 빠지고, 환율이 없으면 원화 환산이 null', async () => {
      hold(1, 'KR1');
      hold(1, 'US1', '2026-01-02', null, { amount: '0.010000' });
      hold(2, 'US1');
      paid('KR1', '100.000000');
      paid('US1', '0.500000');
      taxFree.push({ id: 'KR1', fromDate: '2026-12-01', toDate: null } as TaxFreeDividend);
      rates = [];
      await expect(amounts()).resolves.toEqual([
        [1, { krwAmount: '1000', usdAmount: '0.000000', usdKrwAmount: null }],
        [2, { krwAmount: '0', usdAmount: '5.000000', usdKrwAmount: null }],
      ]);
    });

    it('앱의 배당 내역(DividendHistoryCalculator)과 같은 금액이다', async () => {
      hold(1, 'KR1', '2026-01-02', null, { amount: '7.000000' });
      hold(1, 'KR1', '2026-03-02', '2026-12-15', { accountId: 2, amount: '3.000000', basisDate: '2026-12-15' });
      hold(1, 'US1', '2026-01-02', null, { amount: '1.234567' });
      hold(1, 'US1', '2026-02-02', null, { accountId: 2, amount: '0.010000' });
      hold(2, 'US1', '2026-02-02', null, { amount: '99.000000' });
      splits.push({ id: 'KR1', effectiveDate: '2026-06-01', ratioFrom: '3', ratioTo: '1' } as StockSplit);
      paid('KR1', '361.000000');
      paid('US1', '0.777777');

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${TODAY}T08:30:00+09:00`));
      const history = await new DividendHistoryCalculator(
        new SecurityReader(securityRepository),
        dividendRepository,
        new PurchaseReader(purchaseRepository),
        exchangeRateReader,
        {} as SecurityRefresher,
        new AccountReader(accountRepository, purchaseRepository),
        taxFreeDividendReader,
        new StockSplitReader(splitRepository),
      )
        .calculate({ id: 1, rules: [] }, { from: TODAY, to: TODAY }, undefined, false)
        .finally(() => vi.useRealTimers());

      expect(Number(history.total.afterTaxKrwAmount)).toBeGreaterThan(0);
      expect(Number(history.total.afterTaxUsdAmount)).toBeGreaterThan(0);
      await expect(amounts(NotificationType.DIVIDEND_PAID, [1])).resolves.toEqual([
        [
          1,
          {
            krwAmount: history.total.afterTaxKrwAmount,
            usdAmount: history.total.afterTaxUsdAmount,
            usdKrwAmount: history.total.afterTaxUsdKrwAmount,
          },
        ],
      ]);
    });

    it('알릴 배당이 없으면 금액 조회를 하지 않고, 있으면 사용자 수와 관계없이 한 번씩만 한다', async () => {
      hold(1, 'US1');
      hold(2, 'US1');
      await amounts();
      expect(queries).toEqual(['purchases', 'dividends']);

      queries = [];
      paid('US1', '0.500000');
      await amounts();
      expect(queries.toSorted()).toEqual([
        'accounts',
        'dividends',
        'purchases',
        'rates',
        'securities',
        'splits',
        'taxFree',
      ]);
    });
  });

  it('동의한 사람이나 보유 종목이 없으면 비어 있다', async () => {
    pay({ exDividendDate: '2026-12-29' });
    await expect(targets(NotificationType.EX_DIVIDEND, '2026-12-28', [])).resolves.toEqual([]);
    await expect(targets(NotificationType.EX_DIVIDEND, '2026-12-28')).resolves.toEqual([]);
  });
});
