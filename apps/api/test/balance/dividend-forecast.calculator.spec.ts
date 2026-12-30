import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Between, In } from 'typeorm';
import {
  AccountType,
  Currency,
  DailyExchangeRate,
  Dividend,
  DividendType,
  ExchangeRateReader,
  PurchaseDateBalance,
  Security,
  TaxFreeDividend,
  TaxFreeDividendReader,
} from '@app/common';
import { DividendForecastCalculator } from '../../src/balance/dividend-forecast.calculator.js';
import { PurchaseReader } from '../../src/balance/purchase.reader.js';
import { DividendReader } from '../../src/security/dividend.reader.js';
import { SecurityReader } from '../../src/security/security.reader.js';
import { SecurityRefresher } from '../../src/security/security.refresher.js';
import { splitOf, stockSplitProvider } from '../security/stock-split-providers.js';
import { ACCOUNT, accountProviders } from './account-providers.js';

const KRW = { id: 'KR7476800008', symbol: '476800', name: '리츠', currency: Currency.KRW };
const USD = { id: 'US0378331005', symbol: 'AAPL', name: '애플', currency: Currency.USD };
const USER = { id: 1, rules: [] };
const TODAY = '2026-12-28';
const YEAR = { today: TODAY, to: '2027-11-30' };

const purchase = (
  securityId: string,
  amount: string,
  { purchaseDate = '2025-01-02', saleDate = null as string | null, accountId = 1 } = {},
) => ({ securityId, purchaseDate, amount, price: '1000.000000', saleDate, accountId, basisDate: null });

const dividend = (
  id: string,
  paymentDate: string,
  amount: string,
  { exDividendDate = paymentDate, special = false } = {},
) => ({ id, paymentDate, noticeDate: exDividendDate, exDividendDate, amount, type: DividendType.MONEY, special });

/** 2025·2026년 3·6·9·12월 15일 지급 */
const quarterly = (id: string, amount: string) =>
  ['2025', '2026'].flatMap((year) =>
    ['03', '06', '09', '12'].map((month) => dividend(id, `${year}-${month}-15`, amount)),
  );

describe('DividendForecastCalculator.calculate', () => {
  const splits: Record<string, ReturnType<typeof splitOf>[]> = {};
  const purchaseRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dividendRepository = { find: vi.fn() };
  const exchangeRateRepository = { findOne: vi.fn() };
  const taxFreeRepository = { find: vi.fn() };
  const securityRefresher = { refresh: vi.fn() };
  let calculator: DividendForecastCalculator;

  beforeEach(async () => {
    vi.resetAllMocks();
    delete splits[KRW.id];
    const moduleRef = await Test.createTestingModule({
      providers: [
        DividendForecastCalculator,
        PurchaseReader,
        SecurityReader,
        DividendReader,
        ExchangeRateReader,
        TaxFreeDividendReader,
        stockSplitProvider(splits),
        // 1번 일반 계좌, 2번 ISA
        ...accountProviders([ACCOUNT, { ...ACCOUNT, id: 2, accountType: AccountType.ISA }]),
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(Dividend), useValue: dividendRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: exchangeRateRepository },
        { provide: getRepositoryToken(TaxFreeDividend), useValue: taxFreeRepository },
        { provide: SecurityRefresher, useValue: securityRefresher },
      ],
    }).compile();
    calculator = moduleRef.get(DividendForecastCalculator);
    securityRepository.findBy.mockResolvedValue([KRW]);
    taxFreeRepository.find.mockResolvedValue([]);
    exchangeRateRepository.findOne.mockResolvedValue({ date: '2026-12-24', closingRate: '1400.000000' });
  });

  it('공시된 회차는 확정, 나머지 회차만 추정으로 넣는다 (이번 달 지급분까지 분기배당 4번)', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000')]);
    dividendRepository.find.mockResolvedValue([
      ...quarterly(KRW.id, '100.000000'),
      dividend(KRW.id, '2027-03-20', '120.000000', { exDividendDate: '2027-03-01' }),
    ]);

    const { items, excluded } = await calculator.calculate(USER, YEAR);

    expect(securityRefresher.refresh.mock.calls).toEqual([[KRW]]);
    expect(dividendRepository.find).toHaveBeenCalledWith({
      where: {
        id: In([KRW.id]),
        type: DividendType.MONEY,
        paymentDate: Between('2023-12-28', '2027-11-30'),
      },
      order: { paymentDate: 'ASC', id: 'ASC', noticeDate: 'ASC', sequence: 'ASC' },
    });
    expect(excluded).toEqual([]);
    expect(items.map((i) => [i.type, i.paymentDate, i.exDividendDate, i.krwAmount])).toEqual([
      ['CONFIRMED', '2027-03-20', '2027-03-01', '1200'],
      ['ESTIMATED', '2027-06-15', null, '1200'],
      ['ESTIMATED', '2027-09-15', null, '1200'],
    ]);
    expect(items[0]).toEqual({
      security: KRW,
      type: 'CONFIRMED',
      paymentDate: '2027-03-20',
      exDividendDate: '2027-03-01',
      dividendPerShare: '120',
      quantity: '10',
      krwAmount: '1200',
      // 15.4% = 184.8 → 184
      afterTaxKrwAmount: '1016',
      accounts: [{ accountId: 1, taxed: true, quantity: '10', krwAmount: '1200' }],
    });
  });

  it('한날 나눠 주는 배당은 확정이면 저마다, 추정은 합친 한 회차로 넣는다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000')]);
    dividendRepository.find.mockResolvedValue(
      [
        ...quarterly(KRW.id, '100.000000'),
        dividend(KRW.id, '2027-03-15', '100.000000'),
      ].flatMap((row) => [row, { ...row, amount: '20.000000', sequence: 2 }]),
    );

    const { items } = await calculator.calculate(USER, YEAR);

    expect(items.map((i) => [i.type, i.paymentDate, i.krwAmount])).toEqual([
      ['CONFIRMED', '2027-03-15', '1000'],
      ['CONFIRMED', '2027-03-15', '200'],
      ['ESTIMATED', '2027-06-15', '1200'],
      ['ESTIMATED', '2027-09-15', '1200'],
    ]);
  });

  it('오늘까지 지급된 배당은 넣지 않고 내일 지급분부터 확정이다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '1.000000')]);
    dividendRepository.find.mockResolvedValue([
      dividend(KRW.id, TODAY, '100.000000'),
      dividend(KRW.id, '2026-12-29', '100.000000'),
    ]);
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items.filter((i) => i.type === 'CONFIRMED').map((i) => i.paymentDate)).toEqual(['2026-12-29']);
  });

  it('배당락일이 지난 확정 배당은 락일 보유 수량(이후 매도 포함, 이후 매수 제외), 추정은 현재 수량', async () => {
    purchaseRepository.find.mockResolvedValue([
      purchase(KRW.id, '10.000000'),
      purchase(KRW.id, '5.000000', { saleDate: '2026-12-20' }),
      purchase(KRW.id, '3.000000', { purchaseDate: '2026-12-21' }),
    ]);
    dividendRepository.find.mockResolvedValue([
      ...quarterly(KRW.id, '100.000000').slice(0, -1),
      dividend(KRW.id, '2027-01-05', '100.000000', { exDividendDate: '2026-12-18' }),
    ]);
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items.map((i) => [i.type, i.quantity])).toEqual([
      ['CONFIRMED', '15'],
      ['ESTIMATED', '13'],
      ['ESTIMATED', '13'],
      ['ESTIMATED', '13'],
    ]);
  });

  it('예상 배당락일이 지난 뒤 산 수량은 그 회차에서 뺀다 (연말 기준일, 다음 해 4월 지급)', async () => {
    purchaseRepository.find.mockResolvedValue([
      purchase(KRW.id, '10.000000'),
      purchase(KRW.id, '7.000000', { purchaseDate: '2027-01-05' }),
    ]);
    dividendRepository.find.mockResolvedValue([
      dividend(KRW.id, '2025-04-15', '500.000000', { exDividendDate: '2024-12-27' }),
      dividend(KRW.id, '2026-04-15', '500.000000', { exDividendDate: '2025-12-29' }),
    ]);
    const { items } = await calculator.calculate(USER, { today: '2027-01-10', to: '2027-12-31' });
    expect(items.map((i) => [i.paymentDate, i.quantity])).toEqual([['2027-04-15', '10']]);
  });

  it('USD는 최신 환율로 환산하고 15%를 뗀다. 일반 계좌만 과세, 계좌별 몫을 남긴다', async () => {
    securityRepository.findBy.mockResolvedValue([USD]);
    purchaseRepository.find.mockResolvedValue([
      purchase(USD.id, '10.000000'),
      purchase(USD.id, '30.000000', { accountId: 2 }),
    ]);
    dividendRepository.find.mockResolvedValue(quarterly(USD.id, '0.250000'));
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      dividendPerShare: '0.250000',
      quantity: '40.000000',
      // 10달러 × 1400
      krwAmount: '14000',
      // (10 − 2.5 × 15%) × 1400
      afterTaxKrwAmount: '13475',
      accounts: [
        { accountId: 1, taxed: true, quantity: '10.000000', krwAmount: '3500' },
        { accountId: 2, taxed: false, quantity: '30.000000', krwAmount: '10500' },
      ],
    });
  });

  it('USD 환율이 없으면 원화 금액이 null이다', async () => {
    securityRepository.findBy.mockResolvedValue([USD]);
    exchangeRateRepository.findOne.mockResolvedValue(null);
    purchaseRepository.find.mockResolvedValue([purchase(USD.id, '10.000000')]);
    dividendRepository.find.mockResolvedValue(quarterly(USD.id, '0.250000'));
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items[0]).toMatchObject({ krwAmount: null, afterTaxKrwAmount: null });
  });

  it('비과세 지정 기간에 (예상) 기준일이 들어가면 세금이 0이다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000')]);
    dividendRepository.find.mockResolvedValue(quarterly(KRW.id, '100.000000'));
    taxFreeRepository.find.mockResolvedValue([
      { id: KRW.id, fromDate: '2027-06-01', toDate: '2027-06-30' },
    ]);
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items.map((i) => [i.afterTaxKrwAmount, i.accounts[0].taxed])).toEqual([
      ['846', true],
      ['1000', false],
      ['846', true],
    ]);
  });

  it('분할 전 주당 배당은 현재 주식 수 기준으로 바꾼다', async () => {
    splits[KRW.id] = [splitOf('2026-10-01')];
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000')]);
    dividendRepository.find.mockResolvedValue([
      ...quarterly(KRW.id, '1000.000000').slice(0, -1),
      dividend(KRW.id, '2026-12-15', '100.000000'),
    ]);
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items.map((i) => [i.dividendPerShare, i.quantity, i.krwAmount])).toEqual(
      Array.from({ length: 3 }, () => ['100', '100', '10000']),
    );
  });

  it('특별배당은 공시분만 넣고 반복하지 않으며 정기 회차를 덮지 않는다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '1.000000')]);
    dividendRepository.find.mockResolvedValue([
      ...quarterly(KRW.id, '100.000000'),
      dividend(KRW.id, '2027-01-20', '5000.000000', { special: true }),
    ]);
    const { items } = await calculator.calculate(USER, YEAR);
    expect(items.map((i) => [i.type, i.krwAmount])).toEqual([
      ['CONFIRMED', '5000'],
      ...Array.from({ length: 3 }, () => ['ESTIMATED', '100']),
    ]);
  });

  it('to까지만 돌려준다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '1.000000')]);
    dividendRepository.find.mockResolvedValue(quarterly(KRW.id, '100.000000'));
    const { items } = await calculator.calculate(USER, { today: TODAY, to: '2027-06-30' });
    expect(items.map((i) => i.paymentDate)).toEqual(['2027-03-15', '2027-06-15']);
  });

  it('추정하지 못한 보유 종목은 이유와 함께, 배당 기록이 없는 종목은 넣지 않는다', async () => {
    securityRepository.findBy.mockResolvedValue([KRW, USD]);
    purchaseRepository.find.mockResolvedValue([
      purchase(KRW.id, '1.000000'),
      purchase(USD.id, '1.000000'),
    ]);
    dividendRepository.find.mockResolvedValue([dividend(KRW.id, '2026-12-01', '100.000000')]);
    const { items, excluded } = await calculator.calculate(USER, YEAR);
    expect(items).toEqual([]);
    expect(excluded).toEqual([{ security: KRW, reason: 'UNKNOWN_CYCLE' }]);
  });

  it('전량 매도한 종목은 추정하지 않고, 매도한 지 1년이 넘었으면 갱신도 하지 않는다', async () => {
    purchaseRepository.find.mockResolvedValue([
      purchase(KRW.id, '1.000000', { saleDate: '2026-12-01' }),
      purchase(USD.id, '1.000000', { saleDate: '2025-12-01' }),
    ]);
    dividendRepository.find.mockResolvedValue(quarterly(KRW.id, '100.000000'));
    await expect(calculator.calculate(USER, YEAR)).resolves.toEqual({ items: [], excluded: [] });
    expect(securityRefresher.refresh.mock.calls).toEqual([[KRW]]);
  });

  it('accountId를 주면 그 계좌 매수분만, refresh가 false면 갱신하지 않는다', async () => {
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '1.000000', { accountId: 2 })]);
    dividendRepository.find.mockResolvedValue(quarterly(KRW.id, '100.000000'));
    const { items } = await calculator.calculate(USER, { ...YEAR, accountId: 2 }, false);
    expect(purchaseRepository.find).toHaveBeenCalledWith({ where: { userId: 1, accountId: 2 } });
    expect(securityRefresher.refresh).not.toHaveBeenCalled();
    expect(items[0].afterTaxKrwAmount).toBe('100');
  });
});
