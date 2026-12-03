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

  it('월말(이번 달은 오늘) 기준 종목별·합계 원금, 평가금액, 평가금액+누적배당금', async () => {
    const result = await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-09', to: '2026-11' },
    );

    // 처음부터 마지막 기준일(오늘)까지의 배당을 한 번에 조회
    expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
      { id: 1, rules: [] },
      { to: '2026-11-14' },
    );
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
        purchaseAmount: '100000', evaluationAmount: '120000', dividendAmount: '0', totalAmount: '120000',
      },
      {
        securityId: KRW.id, name: KRW.name, currency: Currency.KRW, quantity: '10',
        purchaseAmount: '10000', evaluationAmount: '11000', dividendAmount: '500', totalAmount: '11500',
      },
      {
        securityId: USD.id, name: USD.name, currency: Currency.USD, quantity: '2.000000',
        purchaseAmount: '265000', evaluationAmount: '303600', dividendAmount: '0', totalAmount: '303600',
      },
    ]);
    expect(sep.total).toEqual({
      purchaseAmount: '375000',
      evaluationAmount: '434600',
      dividendAmount: '500',
      totalAmount: '435100',
    });

    // 10월: 삼성전자 매도(배당 아직 없음) → 빠짐, 리츠 추가 매수 반영
    expect(oct.items.map((i) => i.securityId)).toEqual([KRW.id, USD.id]);
    expect(oct.items[0]).toMatchObject({
      quantity: '15', purchaseAmount: '16000', evaluationAmount: '19500', dividendAmount: '800', totalAmount: '20300',
    });
    expect(oct.items[1]).toMatchObject({ purchaseAmount: '265000', evaluationAmount: '336000' });
    expect(oct.total).toEqual({
      purchaseAmount: '281000',
      evaluationAmount: '355500',
      dividendAmount: '800',
      totalAmount: '356300',
    });

    // 11월(오늘 기준): 삼성전자는 수량 0이지만 매도 후 받은 배당으로 다시 나타남
    expect(nov.items.find((i) => i.securityId === SOLD.id)).toEqual({
      securityId: SOLD.id, name: SOLD.name, currency: Currency.KRW, quantity: '0',
      purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '1000', totalAmount: '1000',
    });
    expect(nov.total).toEqual({
      purchaseAmount: '281000',
      evaluationAmount: '390200',
      dividendAmount: '1800',
      totalAmount: '392000',
    });
    // reinvested를 주지 않으면 null
    expect(nov.reinvested).toBeNull();
  });

  it('reinvested=true면 달마다 원금 합계에서 기준일까지 받은 세후 배당금 누계를 빼 순투입 원금 대비 수익을 계산', async () => {
    const afterTax = (securityId: string, paymentDate: string, krwAmount: string | null, afterTaxKrwAmount: string | null) => ({
      ...dividend(securityId, paymentDate, krwAmount),
      afterTaxKrwAmount,
    });
    dividendHistoryCalculator.calculate.mockResolvedValue({
      months: [
        { items: [afterTax(KRW.id, '2025-12-20', '500', '423')] },
        { items: [afterTax(KRW.id, '2026-10-10', '300', '254')] },
        {
          items: [
            afterTax(SOLD.id, '2026-11-05', '1000', '846'),
            // 원화 환산이 없는 배당은 제외
            afterTax(USD.id, '2026-11-10', null, null),
          ],
        },
      ],
    });

    const result = await service.getMonthlyBalance(
      { id: 1, rules: [] },
      { from: '2026-09', to: '2026-11', reinvested: true },
    );

    const [sep, , nov] = result.months;
    // 9월: 원금 375,000 − 세후 배당 423, 평가 434,600
    expect(sep.reinvested).toEqual({
      principalAmount: '374577',
      reinvestedDividendAmount: '423',
      evaluationAmount: '434600',
      profit: '60023',
      returnRate: '16.02',
    });
    // 11월: 원금 281,000 − 세후 배당 누계 423 + 254 + 846
    expect(nov.reinvested).toEqual({
      principalAmount: '279477',
      reinvestedDividendAmount: '1523',
      evaluationAmount: '390200',
      profit: '110723',
      returnRate: '39.61',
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
        month: '2026-10', date: '2026-10-31', items: [], reinvested: null,
        total: { purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '0', totalAmount: '0' },
      },
      {
        month: '2026-11', date: '2026-11-14', items: [], reinvested: null,
        total: { purchaseAmount: '0', evaluationAmount: '0', dividendAmount: '0', totalAmount: '0' },
      },
    ]);
  });
});
