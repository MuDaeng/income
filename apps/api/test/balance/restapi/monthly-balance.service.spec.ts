import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Currency,
  DailyExchangeRate,
  DailySecurity,
  PurchaseDateBalance,
  Security,
} from '@app/common';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { DividendHistoryCalculator } from '../../../src/balance/dividend-history.calculator.js';
import { PurchaseReader } from '../../../src/balance/purchase.reader.js';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';
import { MonthlyBalanceService } from '../../../src/balance/restapi/monthly-balance.service.js';
import { splitOf, stockSplitProvider } from '../../security/stock-split-providers.js';

const KRW = { id: 'KR7476800008', name: '리츠', currency: Currency.KRW };
const SOLD = { id: 'KR7005930003', name: '삼성전자', currency: Currency.KRW };
const USD = { id: 'US0378331005', name: '애플', currency: Currency.USD };

const purchase = (
  securityId: string,
  purchaseDate: string,
  amount: string,
  price: string,
  saleDate: string | null = null,
  exchangeRate: string | null = null,
) => ({ securityId, purchaseDate, amount, price, saleDate, exchangeRate });

const NO_SALE = { realizedProfit: '0', estimatedSaleCount: 0, missingSaleCount: 0 };
/** 삼성전자 2주: 50,000에 사서 10-20에 매도, 매도가가 없어 09-30 종가 60,000으로 추정 */
const SOLD_REALIZED = { realizedProfit: '20000', estimatedSaleCount: 1, missingSaleCount: 0 };

const PURCHASES = [
  purchase(KRW.id, '2025-12-01', '10.000000', '1000.000000'),
  // 월 중 매수 → 10월부터 반영
  purchase(KRW.id, '2026-10-15', '5.000000', '1200.000000'),
  // 10월 중 전량 매도 → 9월만 보유, 이후엔 배당만 남음
  purchase(SOLD.id, '2026-01-02', '2.000000', '50000.000000', '2026-10-20'),
  // 저장된 구매 환율 우선
  purchase(USD.id, '2026-09-10', '1.000000', '100.000000', null, '1300.000000'),
  // 구매 환율이 없으면 매수일(이전 최근) 환율 = 09-01의 1350
  purchase(USD.id, '2026-09-11', '1.000000', '100.000000'),
  // 마지막 기준일 이후 매수 → 제외
  purchase(KRW.id, '2026-11-20', '100.000000', '1000.000000'),
];

const price = (id: string, date: string, closingPrice: string) => ({
  id,
  date,
  closingPrice,
});
const PRICES = [
  price(KRW.id, '2026-09-30', '1100.000000'),
  price(SOLD.id, '2026-09-30', '60000.000000'),
  // USD는 하루 전(미국 거래일) 날짜까지 본다 → 9월 말일(09-30) 기준은 09-29 종가, 09-30 종가는 안 씀
  price(USD.id, '2026-09-29', '110.000000'),
  price(USD.id, '2026-09-30', '999.000000'),
  price(USD.id, '2026-10-30', '120.000000'),
  price(KRW.id, '2026-10-31', '1300.000000'),
  price(KRW.id, '2026-11-13', '1400.000000'),
  price(USD.id, '2026-11-13', '130.000000'),
];
const RATES = [
  { date: '2026-09-01', closingRate: '1350.000000' },
  { date: '2026-09-30', closingRate: '1380.000000' },
  { date: '2026-10-30', closingRate: '1400.000000' },
  { date: '2026-11-13', closingRate: '1420.000000' },
];

const dividend = (securityId: string, paymentDate: string, krwAmount: string | null) => ({
  securityId,
  paymentDate,
  krwAmount,
});

describe('MonthlyBalanceService.getMonthlyBalance', () => {
  /** 종목 id별 분할. 분할 테스트에서만 채운다 */
  const splits: Record<string, ReturnType<typeof splitOf>[]> = {};
  const purchaseDateBalanceRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dailySecurityRepository = { find: vi.fn() };
  const dailyExchangeRateRepository = { find: vi.fn() };
  const dividendHistoryCalculator = { calculate: vi.fn() };
  let service: MonthlyBalanceService;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: new Date('2026-11-14T03:00:00Z'), toFake: ['Date'] });
    const moduleRef = await Test.createTestingModule({
      providers: [
        stockSplitProvider(splits),
        SecurityReader,
        MonthlyBalanceService,
        PurchaseReader,
        DailyPriceReader,
        ExchangeRateReader,
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseDateBalanceRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(DailySecurity), useValue: dailySecurityRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: dailyExchangeRateRepository },
        { provide: DividendHistoryCalculator, useValue: dividendHistoryCalculator },
      ],
    }).compile();
    service = moduleRef.get(MonthlyBalanceService);

    purchaseDateBalanceRepository.find.mockResolvedValue(PURCHASES);
    securityRepository.findBy.mockResolvedValue([USD, KRW, SOLD]);
    dailySecurityRepository.find.mockResolvedValue(PRICES);
    dailyExchangeRateRepository.find.mockResolvedValue(RATES);
    dividendHistoryCalculator.calculate.mockResolvedValue({
      months: [
        // from 이전 배당도 누적에 포함
        { items: [dividend(KRW.id, '2025-12-20', '500')] },
        { items: [dividend(KRW.id, '2026-10-10', '300')] },
        {
          items: [
            // 매도 후 지급된 배당 (기준일엔 보유했던 배당)
            dividend(SOLD.id, '2026-11-05', '1000'),
            // 원화 환산이 없는 배당은 제외
            dividend(USD.id, '2026-11-10', null),
          ],
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('월말(이번 달은 오늘) 기준 종목별·합계 원금, 평가금액, 누적배당금, 실제 원금·수익금·수익률', async () => {
    const result = await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-09', to: '2026-11' },
    );

    // 처음부터 마지막 기준일(오늘)까지의 배당을 한 번에 조회
    expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
      { id: 1, rules: [] },
      { to: '2026-11-14' },
      expect.any(Array),
    );
    // 매수분은 한 요청에서 한 번만 조회하고, 마지막 기준일로 거르기 전 목록을 calculate에 그대로 넘긴다
    // (calculate가 직접 조회하던 findByUser(userId, accountId) 결과와 같다)
    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledTimes(1);
    expect(dividendHistoryCalculator.calculate.mock.calls[0][2]).toBe(PURCHASES);
    expect(result.from).toBe('2026-09');
    expect(result.to).toBe('2026-11');
    expect(result.months.map((m) => [m.month, m.date])).toEqual([
      ['2026-09', '2026-09-30'],
      ['2026-10', '2026-10-31'],
      ['2026-11', '2026-11-14'],
    ]);

    const [sep, oct, nov] = result.months;

    // 9월: 삼성전자 보유 중, USD는 원금 130,000 + 135,000, 평가 2 × 110 × 1380
    expect(sep.items).toEqual([
      {
        securityId: SOLD.id, name: SOLD.name, currency: Currency.KRW, quantity: '2',
        purchaseAmount: '100000', evaluationAmount: '120000', dividendAmount: '0', afterTaxDividendAmount: '0',
        ...NO_SALE, principalAmount: '100000', profit: '20000', returnRate: '20.00',
      },
      {
        securityId: KRW.id, name: KRW.name, currency: Currency.KRW, quantity: '10',
        purchaseAmount: '10000', evaluationAmount: '11000', dividendAmount: '500', afterTaxDividendAmount: '500',
        // 실제 원금 = 10,000 − 500, 실제 수익금 = (11,000 − 10,000) + 500
        ...NO_SALE, principalAmount: '9500', profit: '1500', returnRate: '15.78',
      },
      {
        securityId: USD.id, name: USD.name, currency: Currency.USD, quantity: '2.000000',
        purchaseAmount: '265000', evaluationAmount: '303600', dividendAmount: '0', afterTaxDividendAmount: '0',
        ...NO_SALE, principalAmount: '265000', profit: '38600', returnRate: '14.56',
      },
    ]);
    expect(sep.total).toEqual({
      purchaseAmount: '375000',
      evaluationAmount: '434600',
      dividendAmount: '500', afterTaxDividendAmount: '500',
      ...NO_SALE, principalAmount: '374500',
      profit: '60100',
      returnRate: '16.04',
    });

    // 10월: 삼성전자 매도 → 수량 0, 매매손익만 남음. 리츠 추가 매수 반영
    expect(oct.items.map((i) => i.securityId)).toEqual([SOLD.id, KRW.id, USD.id]);
    expect(oct.items[0]).toMatchObject({
      quantity: '0', purchaseAmount: '0', ...SOLD_REALIZED, principalAmount: '-20000', profit: '20000', returnRate: null,
    });
    expect(oct.items[1]).toMatchObject({
      quantity: '15', purchaseAmount: '16000', evaluationAmount: '19500', dividendAmount: '800', afterTaxDividendAmount: '800', principalAmount: '15200', profit: '4300', returnRate: '28.28',
    });
    expect(oct.items[2]).toMatchObject({ purchaseAmount: '265000', evaluationAmount: '336000' });
    expect(oct.total).toEqual({
      purchaseAmount: '281000',
      evaluationAmount: '355500',
      dividendAmount: '800', afterTaxDividendAmount: '800',
      ...SOLD_REALIZED,
      // 281,000 − 매매손익 20,000 − 배당 800
      principalAmount: '260200',
      profit: '95300',
      returnRate: '36.62',
    });

    // 11월(오늘 기준): 삼성전자는 수량 0이지만 매도 후 받은 배당으로 다시 나타남
    expect(nov.items.find((i) => i.securityId === SOLD.id)).toEqual({
      securityId: SOLD.id, name: SOLD.name, currency: Currency.KRW, quantity: '0',
      purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '1000', afterTaxDividendAmount: '1000',
      // 매도 후 배당만 남으면 실제 원금이 음수 → 수익률 없음
      ...SOLD_REALIZED, principalAmount: '-21000', profit: '21000', returnRate: null,
    });
    expect(nov.total).toEqual({
      purchaseAmount: '281000',
      evaluationAmount: '390200',
      dividendAmount: '1800', afterTaxDividendAmount: '1800',
      ...SOLD_REALIZED,
      principalAmount: '259200',
      profit: '131000',
      returnRate: '50.54',
    });
  });

  it('accountId를 주면 그 계좌 매수분과 그 보유분의 배당만으로 계산', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-10', to: '2026-11', accountId: 2 },
    );

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledWith({
      where: { userId: 1, accountId: 2 },
    });
    expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
      { id: 1, rules: [] },
      { to: '2026-11-14', accountId: 2 },
      expect.any(Array),
    );
  });

  it('accountId가 없으면 전체 계좌로 조회', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    await service.getMonthlyBalance({ id: 1, rules: [] }, { from: '2026-11', to: '2026-11' });

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledWith({
      where: { userId: 1 },
    });
    expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
      { id: 1, rules: [] },
      { to: '2026-11-14' },
      expect.any(Array),
    );
  });

  it('보유 중인 종목의 기준일 이전 시세가 없으면 404', async () => {
    dailySecurityRepository.find.mockResolvedValue(
      PRICES.filter((p) => p.id !== KRW.id),
    );

    await expect(
      service.getMonthlyBalance({ id: 1, rules: [] }, { from: '2026-09', to: '2026-09' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('보유분도 배당도 없으면 빈 월 목록 값', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    const result = await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-10', to: '2026-11' },
    );

    expect(securityRepository.findBy).not.toHaveBeenCalled();
    expect(result.months).toEqual([
      {
        month: '2026-10', date: '2026-10-31', items: [],
        total: {
          purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '0', afterTaxDividendAmount: '0',
          ...NO_SALE, principalAmount: '0', profit: '0', returnRate: null,
        },
      },
      {
        month: '2026-11', date: '2026-11-14', items: [],
        total: {
          purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '0', afterTaxDividendAmount: '0',
          ...NO_SALE, principalAmount: '0', profit: '0', returnRate: null,
        },
      },
    ]);
  });

  it('매매손익: 매도일이 기준일 당일이면 들어가고, 출고는 빼고, 환율은 매도 환율 → 매도일 환율, 시세가 없으면 건수로 알린다', async () => {
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });
    const sold = (id: string, saleDate: string, values: object) => ({
      ...purchase(id, '2026-09-10', '1.000000', '100.000000', saleDate, '1300.000000'),
      ...values,
    });
    purchaseDateBalanceRepository.find.mockResolvedValue([
      // 9월 말일 당일 매도: 110 × 1400 − 100 × 1300 = 24,000
      sold(USD.id, '2026-09-30', { salePrice: '110.000000', saleExchangeRate: '1400.000000' }),
      // 10월 매도, 환율은 매도일 이전 최근(10-30) 1400: 120 × 1400 − 130,000 = 38,000
      sold(USD.id, '2026-10-31', { salePrice: '120.000000' }),
      sold(USD.id, '2026-10-31', { saleKind: 'TRANSFER_OUT' }),
      // 매도일 이전 종가 없음
      sold(SOLD.id, '2026-09-20', {}),
    ]);

    const { months } = await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-09', to: '2026-10' },
    );

    expect(months.map(({ total }) => total)).toMatchObject([
      // 보유 중인 2주 평가손익 2 × 110 × 1380 − 260,000 = 43,600도 더해진다
      { realizedProfit: '24000', profit: '67600', estimatedSaleCount: 0, missingSaleCount: 1 },
      { realizedProfit: '62000', profit: '62000', estimatedSaleCount: 0, missingSaleCount: 1 },
    ]);
  });

  describe('분할', () => {
    afterEach(() => {
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('분할 월의 앞뒤로 수량만 바뀌고 원금·평가금액은 그대로다', async () => {
      splits[KRW.id] = [splitOf('2026-10-20')];
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW.id, '2025-12-01', '10.000000', '1000.000000'),
      ]);
      securityRepository.findBy.mockResolvedValue([KRW]);
      dailySecurityRepository.find.mockResolvedValue([
        price(KRW.id, '2026-09-30', '1100.000000'),
        price(KRW.id, '2026-10-30', '110.000000'),
      ]);
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

      const { months } = await service.getMonthlyBalance(
        { id: 1, rules: [] },
        { from: '2026-09', to: '2026-10' },
      );

      expect(
        months.map(({ items: [item] }) => [item.quantity, item.purchaseAmount, item.evaluationAmount]),
      ).toEqual([
        ['10', '10000', '11000'],
        ['100', '10000', '11000'],
      ]);
    });
  });
});
