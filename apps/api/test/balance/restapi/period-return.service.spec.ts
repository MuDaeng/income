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
import { PurchaseRateReader } from '../../../src/balance/purchase-rate.reader.js';
import { SaleReader } from '../../../src/balance/sale.reader.js';
import { PurchaseReader } from '../../../src/balance/purchase.reader.js';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';
import { PeriodReturnService } from '../../../src/balance/restapi/period-return.service.js';
import { splitOf, stockSplitProvider } from '../../security/stock-split-providers.js';

const KRW = { id: 'KR7476800008', name: '리츠', currency: Currency.KRW };
const USD = { id: 'US0378331005', name: '애플', currency: Currency.USD };
const SOLD = { id: 'KR7005930003', name: '삼성전자', currency: Currency.KRW };

const purchase = (
  securityId: string,
  purchaseDate: string,
  amount: string,
  price: string,
  saleDate: string | null = null,
) => ({ securityId, purchaseDate, amount, price, saleDate });

// 종목별 날짜 → 종가
const PRICES: Record<string, Record<string, string>> = {
  [KRW.id]: { '2026-11-06': '4000.000000' },
  [USD.id]: { '2026-02-02': '105.000000', '2026-11-06': '110.000000' },
  [SOLD.id]: {
    '2025-04-01': '40000.000000',
    '2026-11-22': '190000.000000',
    '2026-11-23': '140000.000000',
  },
};

const RATES: Record<string, string> = {
  '2026-01-02': '1400.000000',
  '2026-02-02': '1450.000000',
  '2026-11-06': '1350.000000',
};

const NO_SALE = { realizedProfit: '0', estimatedSaleCount: 0, missingSaleCount: 0 };

describe('PeriodReturnService.getPeriodReturn', () => {
  /** 종목 id별 분할. 분할 테스트에서만 채운다 */
  const splits: Record<string, ReturnType<typeof splitOf>[]> = {};
  const purchaseDateBalanceRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dailySecurityRepository = { findOne: vi.fn() };
  const dailyExchangeRateRepository = { findOne: vi.fn() };
  const dividendHistoryCalculator = { calculate: vi.fn() };
  let service: PeriodReturnService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        stockSplitProvider(splits),
        SecurityReader,
        PeriodReturnService,
        PurchaseReader,
        PurchaseRateReader,
        SaleReader,
        DailyPriceReader,
        ExchangeRateReader,
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseDateBalanceRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(DailySecurity), useValue: dailySecurityRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: dailyExchangeRateRepository },
        { provide: DividendHistoryCalculator, useValue: dividendHistoryCalculator },
      ],
    }).compile();
    service = moduleRef.get(PeriodReturnService);

    securityRepository.findBy.mockResolvedValue([KRW, USD, SOLD]);
    // LessThanOrEqual(date)의 값으로 그날(이전 최근) 종가를, date 조건이 없으면(findLatest) 가장 최근 종가를 돌려준다
    dailySecurityRepository.findOne.mockImplementation(
      ({ where }: { where: { id: string; date?: { value: string } } }) => {
        const prices = PRICES[where.id] ?? {};
        const date = Object.keys(prices)
          .filter((d) => where.date === undefined || d <= where.date.value)
          .sort()
          .at(-1);
        return Promise.resolve(
          date ? { id: where.id, date, closingPrice: prices[date] } : null,
        );
      },
    );
    // LessThanOrEqual(date)의 값으로 그날(이전 최근) 환율을 돌려준다
    dailyExchangeRateRepository.findOne.mockImplementation(
      ({ where }: { where: { date: { value: string } } }) => {
        const date = Object.keys(RATES)
          .filter((d) => d <= where.date.value)
          .sort()
          .at(-1);
        return Promise.resolve(
          date ? { date, currency: Currency.USD, closingRate: RATES[date] } : null,
        );
      },
    );
  });

  it('종료일 보유분 평가 + 기간 배당금으로 종목별·전체 원금 대비 수익을 계산한다', async () => {
    const purchases = [
      purchase(KRW.id, '2026-01-02', '1000.000000', '5000.000000'),
      purchase(KRW.id, '2026-02-02', '500.000000', '4800.000000'),
      // 종료일 이후 매수 → 제외
      purchase(KRW.id, '2026-12-01', '100.000000', '4000.000000'),
      // 매수일 환율이 다른 두 매수분
      purchase(USD.id, '2026-01-02', '10.000000', '100.000000'),
      purchase(USD.id, '2026-02-03', '5.000000', '104.000000'),
      // 종료일 이전 전량 매도 → 평가 0, 배당만
      purchase(SOLD.id, '2026-01-02', '10.000000', '50000.000000', '2026-06-01'),
    ];
    purchaseDateBalanceRepository.find.mockResolvedValue(purchases);
    dividendHistoryCalculator.calculate.mockResolvedValue({
      months: [
        {
          items: [
            { securityId: KRW.id, usdAmount: null, krwAmount: '30000', afterTaxUsdAmount: null, afterTaxKrwAmount: '25380' },
            { securityId: USD.id, usdAmount: '2.500000', krwAmount: '3500', afterTaxUsdAmount: '2.125000', afterTaxKrwAmount: '2975' },
            { securityId: SOLD.id, usdAmount: null, krwAmount: '3610', afterTaxUsdAmount: null, afterTaxKrwAmount: '3054' },
          ],
        },
        {
          items: [
            { securityId: KRW.id, usdAmount: null, krwAmount: '45000', afterTaxUsdAmount: null, afterTaxKrwAmount: '38070' },
            // 환율 없는 배당은 원화 합계에서 빠진다
            { securityId: USD.id, usdAmount: '3.750000', krwAmount: null, afterTaxUsdAmount: '3.187500', afterTaxKrwAmount: null },
          ],
        },
      ],
    });

    const result = await service.getPeriodReturn(
      { id: 1, rules: [] },
      { from: '2026-01-01', to: '2026-11-30' },
    );

    // 세후 배당 누계를 위해 처음부터 종료일까지 한 번 조회하고, 기간 배당은 지급일로 거른다
    expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
      { id: 1, rules: [] },
      { to: '2026-11-30' },
      expect.any(Array),
    );
    // 매수분은 한 요청에서 한 번만 조회하고, 그 목록(종료일 이후 매수분 포함)을 calculate에 그대로 넘긴다
    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledTimes(1);
    expect(dividendHistoryCalculator.calculate.mock.calls[0][2]).toBe(purchases);
    expect(result.exchangeRate).toBe('1350');
    expect(result.exchangeRateDate).toBe('2026-11-06');

    const [samsung, reits, apple] = result.evaluation.items;
    // 1500주, 원금 5,000,000 + 2,400,000, 평가 4,000 × 1500
    expect(reits).toMatchObject({
      quantity: '1500',
      closingPrice: '4000',
      priceDate: '2026-11-06',
      usdPurchaseAmount: null,
      krwPurchaseAmount: '7400000',
      krwEvaluationAmount: '6000000',
      profit: '-1400000',
      returnRate: '-18.91',
    });
    // 원금: 1000 × 1400 + 520 × 1450(2026-02-02 환율) = 2,154,000 / 평가: 1650 × 1350 = 2,227,500
    expect(apple).toMatchObject({
      quantity: '15.000000',
      usdPurchaseAmount: '1520.000000',
      usdEvaluationAmount: '1650.000000',
      krwPurchaseAmount: '2154000',
      krwEvaluationAmount: '2227500',
      profit: '73500',
      returnRate: '3.41',
    });
    expect(samsung).toMatchObject({
      quantity: '0',
      closingPrice: null,
      krwPurchaseAmount: '0',
      krwEvaluationAmount: '0',
      returnRate: '0.00',
    });
    // 모든 매수가 시작일 이후 → 기준금액 = 원금
    expect(result.startExchangeRate).toBeNull();
    expect(reits).toMatchObject({
      startClosingPrice: null,
      krwBaseAmount: '7400000',
    });
    expect(result.evaluation.total).toEqual({
      purchaseAmount: '9554000',
      baseAmount: '9554000',
      // 모두 시작일 이후 매수 → 전부 기간 중 매수분
      heldBaseAmount: '0',
      boughtBaseAmount: '9554000',
      evaluationAmount: '8227500',
      profit: '-1326500',
      returnRate: '-13.88',
    });

    expect(result.dividend.items).toEqual([
      { securityId: SOLD.id, name: '삼성전자', currency: Currency.KRW, usdAmount: null, krwAmount: '3610', afterTaxUsdAmount: null, afterTaxKrwAmount: '3054' },
      { securityId: KRW.id, name: '리츠', currency: Currency.KRW, usdAmount: null, krwAmount: '75000', afterTaxUsdAmount: null, afterTaxKrwAmount: '63450' },
      { securityId: USD.id, name: '애플', currency: Currency.USD, usdAmount: '6.250000', krwAmount: '3500', afterTaxUsdAmount: '5.312500', afterTaxKrwAmount: '2975' },
    ]);
    expect(result.dividend.total).toEqual({
      usdAmount: '6.250000',
      krwAmount: '82110',
      afterTaxUsdAmount: '5.312500',
      afterTaxKrwAmount: '69479',
    });

    expect(result.total.items[1]).toEqual({
      securityId: KRW.id,
      name: '리츠',
      purchaseAmount: '7400000',
      baseAmount: '7400000',
      heldBaseAmount: '0',
      boughtBaseAmount: '7400000',
      evaluationAmount: '6000000',
      dividendAmount: '75000',
      ...NO_SALE,
      // 실제 원금 = 7,400,000 − 63,450 (재투자한 세후 배당), 실제 수익금 = (6,000,000 − 7,400,000) + 75,000
      principalAmount: '7336550',
      profit: '-1325000',
      returnRate: '-18.06',
      // 세후: 실제 원금 7,400,000 − 63,450, 실제 수익금 (6,000,000 − 7,400,000) + 63,450
      afterTaxDividendAmount: '63450',
      afterTaxPrincipalAmount: '7336550',
      afterTaxProfit: '-1336550',
      afterTaxReturnRate: '-18.21',
      // 세후 배당 누계(처음부터 종료일까지)로 원금을 배당금·실제 원금으로 나눔
      cumulativeAfterTaxDividendAmount: '63450',
      cumulativePrincipalAmount: '7336550',
      cumulativeDividendShare: '0.85',
      cumulativePrincipalShare: '99.14',
    });
    expect(result.total.total).toEqual({
      purchaseAmount: '9554000',
      baseAmount: '9554000',
      // 모두 시작일 이후 매수 → 전부 기간 중 매수분
      heldBaseAmount: '0',
      boughtBaseAmount: '9554000',
      evaluationAmount: '8227500',
      dividendAmount: '82110',
      // 삼성전자 10주: 매도가가 없어 매도일(06-01) 이전 최근 종가 40,000으로 추정 → 400,000 − 500,000
      realizedProfit: '-100000',
      estimatedSaleCount: 1,
      missingSaleCount: 0,
      // 9,554,000 + 100,000 − 69,479
      principalAmount: '9584521',
      profit: '-1344390',
      returnRate: '-14.02',
      afterTaxDividendAmount: '69479',
      afterTaxPrincipalAmount: '9584521',
      afterTaxProfit: '-1357021',
      afterTaxReturnRate: '-14.15',
      cumulativeAfterTaxDividendAmount: '69479',
      cumulativePrincipalAmount: '9484521',
      cumulativeDividendShare: '0.72',
      cumulativePrincipalShare: '99.27',
    });
  });

  it('기간 배당금은 시작일 이후 지급분만, 세후 배당 누계는 첫 매수일부터 종료일까지 받은 전부로 원금 대비 비율을 낸다', async () => {
    // 원금 120,000 (시작일 전 매수, 시작 종가가 없어 기준금액 = 원금)
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW.id, '2026-01-02', '30.000000', '4000.000000'),
    ]);
    dividendHistoryCalculator.calculate.mockResolvedValue({
      months: [
        {
          items: [
            // 시작일 전 지급 → 기간 배당금에서 빠지고 누계에만 들어감
            { securityId: KRW.id, paymentDate: '2026-03-10', usdAmount: null, krwAmount: '9456', afterTaxUsdAmount: null, afterTaxKrwAmount: '8000' },
          ],
        },
        {
          items: [
            { securityId: KRW.id, paymentDate: '2026-09-10', usdAmount: null, krwAmount: '4728', afterTaxUsdAmount: null, afterTaxKrwAmount: '4000' },
          ],
        },
      ],
    });

    const result = await service.getPeriodReturn(
      { id: 1, rules: [] },
      { from: '2026-06-01', to: '2026-11-30' },
    );

    expect(result.dividend.total).toMatchObject({ krwAmount: '4728', afterTaxKrwAmount: '4000' });
    expect(result.total.total).toMatchObject({
      purchaseAmount: '120000',
      dividendAmount: '4728',
      afterTaxDividendAmount: '4000',
      // 누계 8,000 + 4,000 → 원금 120,000 = 배당 12,000 (10%) + 실제 원금 108,000 (90%)
      cumulativeAfterTaxDividendAmount: '12000',
      cumulativePrincipalAmount: '108000',
      cumulativeDividendShare: '10.00',
      cumulativePrincipalShare: '90.00',
    });
    expect(result.total.items.find((i) => i.securityId === KRW.id)).toMatchObject({
      cumulativeAfterTaxDividendAmount: '12000',
      cumulativeDividendShare: '10.00',
    });
  });

  it('USD 매수분에 저장된 구매 환율이 있으면 매수일 환율 대신 그 환율로 원금을 환산한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      // 저장 환율 1300 (매수일 환율 1400은 안 씀), 매수일 이전 환율이 없어도 404가 아님
      { ...purchase(USD.id, '2025-12-31', '10.000000', '100.000000'), exchangeRate: '1300.000000' },
      // 저장 환율 없음 → 2026-02-02 환율 1450
      { ...purchase(USD.id, '2026-02-03', '5.000000', '104.000000'), exchangeRate: null },
    ]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    const result = await service.getPeriodReturn(
      { id: 1, rules: [] },
      { from: '2026-01-01', to: '2026-11-30' },
    );

    // 1000 × 1300 + 520 × 1450 = 2,054,000
    // 시작일(2026-01-01) 이전 종가·환율이 없으므로 시작일 전 매수분도 원금 기준
    expect(
      result.evaluation.items.find((item) => item.securityId === USD.id),
    ).toMatchObject({ krwPurchaseAmount: '2054000', krwBaseAmount: '2054000' });
    // 환율은 저장 환율이 없는 매수분, 종료일, 시작일만 조회
    expect(dailyExchangeRateRepository.findOne).toHaveBeenCalledTimes(3);
  });

  describe('기준금액 (시작일 전 매수분은 시작일 전날 종가, 시작일 당일·기간 중 매수분은 원금)', () => {
    const user = { id: 1, rules: [] };

    beforeEach(() => {
      securityRepository.findBy.mockResolvedValue([SOLD]);
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });
      // 장 마감 뒤
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-23T16:00:00+09:00'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const samsung = async (from: string, to = '2026-11-23') =>
      (await service.getPeriodReturn(user, { from, to })).total.items[0];

    it('매수일부터 보면 원금 대비: 4만 → 14만 = +10만', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2025-04-01', '1.000000', '40000.000000'),
      ]);

      expect(await samsung('2025-04-01')).toMatchObject({
        purchaseAmount: '40000',
        baseAmount: '40000',
        evaluationAmount: '140000',
        profit: '100000',
      });
    });

    it('시작일 전 매수분은 시작일 전날 종가 기준: 11-23 하루만 보면 19만 → 14만 = −5만', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2025-04-01', '1.000000', '40000.000000'),
      ]);

      const result = await service.getPeriodReturn(user, {
        from: '2026-11-23',
        to: '2026-11-23',
      });

      expect(result.evaluation.items[0]).toMatchObject({
        startClosingPrice: '190000',
        startPriceDate: '2026-11-22',
        krwPurchaseAmount: '40000',
        krwBaseAmount: '190000',
        // 시작일 전 매수분이라 전부 기존 보유분
        krwHeldBaseAmount: '190000',
        krwBoughtBaseAmount: '0',
        krwEvaluationAmount: '140000',
        profit: '-50000',
        returnRate: '-26.31',
      });
      expect(result.total.total).toMatchObject({
        purchaseAmount: '40000',
        baseAmount: '190000',
        heldBaseAmount: '190000',
        boughtBaseAmount: '0',
        profit: '-50000',
      });
    });

    it('시작일 당일 매수분은 원금 기준이고, 기존 보유분은 전날 종가 기준이라 시작일 하루 변동도 들어간다', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2025-04-01', '1.000000', '40000.000000'),
        purchase(SOLD.id, '2026-11-23', '1.000000', '170000.000000'),
      ]);

      // 기존 1주: 전날(11-22) 종가 19만 → 14만 = −5만, 시작일에 산 1주: 17만 → 14만 = −3만
      expect(await samsung('2026-11-23')).toMatchObject({
        purchaseAmount: '210000',
        baseAmount: '360000',
        // 기존 보유분(전날 종가 19만) + 기간 중 매수분(원금 17만)
        heldBaseAmount: '190000',
        boughtBaseAmount: '170000',
        evaluationAmount: '280000',
        profit: '-80000',
      });
    });

    it('장 마감(15:30) 전이면 오늘 종가가 저장돼 있어도 전날 종가로 평가', async () => {
      vi.setSystemTime(new Date('2026-11-23T13:00:00+09:00'));
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2026-11-23', '1.000000', '170000.000000'),
      ]);

      const result = await service.getPeriodReturn(user, {
        from: '2026-11-23',
        to: '2026-11-23',
      });

      expect(result.evaluation.items[0]).toMatchObject({
        closingPrice: '190000',
        priceDate: '2026-11-22',
        krwBaseAmount: '170000',
        profit: '20000',
      });
    });

    it('시작일 종가가 없으면 원금 기준', async () => {
      securityRepository.findBy.mockResolvedValue([KRW]);
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW.id, '2026-01-02', '10.000000', '5000.000000'),
      ]);

      const result = await service.getPeriodReturn(user, {
        from: '2026-03-01',
        to: '2026-11-23',
      });

      expect(result.evaluation.items[0]).toMatchObject({
        startClosingPrice: null,
        krwBaseAmount: '50000',
        // 원금으로 대신했어도 시작일 전 매수분이라 기존 보유분
        krwHeldBaseAmount: '50000',
        krwBoughtBaseAmount: '0',
        krwEvaluationAmount: '40000',
        profit: '-10000',
      });
    });

    it('USD 시작일 전 매수분은 시작일 전날 종가 × 시작일 전날 환율', async () => {
      securityRepository.findBy.mockResolvedValue([USD]);
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(USD.id, '2026-01-02', '10.000000', '100.000000'),
      ]);

      // 시작 04일(수) → 미국 03일(화) 장이 있으므로 그 전날까지: 02-02 종가, 환율은 02-03 이전 최근 = 02-02
      PRICES[USD.id]['2026-02-03'] = '106.000000';
      let result;
      try {
        result = await service.getPeriodReturn(user, {
          from: '2026-02-04',
          to: '2026-11-23',
        });
      } finally {
        delete PRICES[USD.id]['2026-02-03'];
      }

      expect(result.startExchangeRate).toBe('1450');
      expect(result.startExchangeRateDate).toBe('2026-02-02');
      // 원금 1000 × 1400, 기준 1050 × 1450, 평가 1100 × 1350
      expect(result.evaluation.items[0]).toMatchObject({
        startClosingPrice: '105.000000',
        usdPurchaseAmount: '1000.000000',
        usdBaseAmount: '1050.000000',
        krwPurchaseAmount: '1400000',
        krwBaseAmount: '1522500',
        krwEvaluationAmount: '1485000',
        profit: '-37500',
      });
    });

    describe('USD 하루치 = 그날 기준 가장 최근에 끝난 미국 거래일의 변동 (11-19 목 115, 11-20 금 120, 11-23 월 125)', () => {
      const withPrices = async <T>(
        extra: Record<string, string>,
        run: () => Promise<T>,
      ): Promise<T> => {
        const prices = {
          '2026-11-19': '115.000000',
          '2026-11-20': '120.000000',
          ...extra,
        };
        Object.assign(PRICES[USD.id], prices);
        try {
          return await run();
        } finally {
          for (const date of Object.keys(prices)) {
            delete PRICES[USD.id][date];
          }
        }
      };

      beforeEach(() => {
        securityRepository.findBy.mockResolvedValue([USD]);
        purchaseDateBalanceRepository.find.mockResolvedValue([
          purchase(USD.id, '2026-01-02', '10.000000', '100.000000'),
        ]);
      });

      it('월~화: 금요일·월요일 두 거래일치 (시작 11-19 목 종가, 종료 11-23 월 종가)', async () => {
        vi.setSystemTime(new Date('2026-11-24T16:00:00+09:00'));
        const result = await withPrices({ '2026-11-23': '125.000000' }, () =>
          service.getPeriodReturn(user, {
            from: '2026-11-23',
            to: '2026-11-24',
          }),
        );

        // 기준 115 × 10 × 1350, 평가 125 × 10 × 1350
        expect(result.evaluation.items[0]).toMatchObject({
          startClosingPrice: '115.000000',
          startPriceDate: '2026-11-19',
          closingPrice: '125.000000',
          priceDate: '2026-11-23',
          krwBaseAmount: '1552500',
          krwEvaluationAmount: '1687500',
          profit: '135000',
        });
      });

      it.each([
        ['토요일', '2026-11-21'],
        ['일요일', '2026-11-22'],
        ['월요일', '2026-11-23'],
      ])('%s 하루는 금요일 변동 (목 115 → 금 120)', async (_, date) => {
        vi.setSystemTime(new Date(`${date}T16:00:00+09:00`));
        const result = await withPrices({}, () =>
          service.getPeriodReturn(user, { from: date, to: date }),
        );

        expect(result.evaluation.items[0]).toMatchObject({
          startPriceDate: '2026-11-19',
          priceDate: '2026-11-20',
          krwBaseAmount: '1552500',
          krwEvaluationAmount: '1620000',
          profit: '67500',
        });
      });

      it('지난 미국 휴장(월) 다음 날 화요일 하루는 직전 거래일 금요일 변동', async () => {
        vi.setSystemTime(new Date('2026-11-26T16:00:00+09:00'));
        // 11-23 일봉 없음(휴장), 11-24 일봉이 있어 휴장이 확정됨
        const result = await withPrices({ '2026-11-24': '130.000000' }, () =>
          service.getPeriodReturn(user, {
            from: '2026-11-24',
            to: '2026-11-24',
          }),
        );

        expect(result.evaluation.items[0]).toMatchObject({
          startPriceDate: '2026-11-19',
          priceDate: '2026-11-20',
          profit: '67500',
        });
      });

      it('오늘 새벽 미국 일봉이 아직 수집 전이면 0 (당기지 않음)', async () => {
        vi.setSystemTime(new Date('2026-11-24T10:00:00+09:00'));
        const result = await withPrices({}, () =>
          service.getPeriodReturn(user, {
            from: '2026-11-24',
            to: '2026-11-24',
          }),
        );

        expect(result.evaluation.items[0]).toMatchObject({
          startPriceDate: '2026-11-20',
          priceDate: '2026-11-20',
          profit: '0',
        });
      });
    });
  });

  it('USD 매수일 이전 환율이 없으면 404', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(USD.id, '2025-12-31', '1.000000', '100.000000'),
    ]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    await expect(
      service.getPeriodReturn({ id: 1, rules: [] }, { from: '2026-01-01', to: '2026-11-30' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('보유·배당 종목이 없으면 0으로 채운 빈 결과', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

    const result = await service.getPeriodReturn(
      { id: 1, rules: [] },
      { from: '2026-01-01', to: '2026-11-30' },
    );

    expect(securityRepository.findBy).not.toHaveBeenCalled();
    expect(result.evaluation.items).toEqual([]);
    expect(result.total.total).toEqual({
      purchaseAmount: '0',
      baseAmount: '0',
      heldBaseAmount: '0',
      boughtBaseAmount: '0',
      evaluationAmount: '0',
      dividendAmount: '0',
      ...NO_SALE,
      principalAmount: '0',
      profit: '0',
      // 실제 원금 0 → 수익률 없음
      returnRate: null,
      afterTaxDividendAmount: '0',
      afterTaxPrincipalAmount: '0',
      afterTaxProfit: '0',
      afterTaxReturnRate: null,
      cumulativeAfterTaxDividendAmount: '0',
      cumulativePrincipalAmount: '0',
      cumulativeDividendShare: null,
      cumulativePrincipalShare: null,
    });
    expect(result.exchangeRate).toBeNull();
  });

  it('accountId를 주면 그 계좌 매수분과 그 보유분의 배당만으로 계산, 없으면 전체', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });
    const range = { from: '2026-01-01', to: '2026-11-30' };

    await service.getPeriodReturn({ id: 1, rules: [] }, { ...range, accountId: 2 });
    await service.getPeriodReturn({ id: 1, rules: [] }, range);

    expect(purchaseDateBalanceRepository.find.mock.calls).toEqual([
      [{ where: { userId: 1, accountId: 2 } }],
      [{ where: { userId: 1 } }],
    ]);
    expect(dividendHistoryCalculator.calculate.mock.calls).toEqual([
      [{ id: 1, rules: [] }, { to: range.to, accountId: 2 }, expect.any(Array)],
      [{ id: 1, rules: [] }, { to: range.to }, expect.any(Array)],
    ]);
  });

  describe('매매손익', () => {
    const user = { id: 1, rules: [] };
    // 02-02(105) 뒤로 이어지는 미국 거래일
    const USD_BARS = {
      '2026-02-03': '106.000000',
      '2026-02-04': '107.000000',
      '2026-02-05': '104.000000',
    };
    const sold = (
      id: string,
      purchaseDate: string,
      saleDate: string | null,
      values: object = {},
    ) => ({ ...purchase(id, purchaseDate, '1.000000', '100.000000', saleDate), ...values });
    const totalOf = async (from: string | undefined, to: string) =>
      (await service.getPeriodReturn(user, { from, to })).total;

    beforeEach(() => {
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });
      PRICES[KRW.id] = {
        '2026-03-02': '110.000000',
        '2026-03-03': '130.000000',
        '2026-03-04': '125.000000',
        '2026-03-05': '140.000000',
        '2026-03-06': '150.000000',
      };
      Object.assign(PRICES[USD.id], USD_BARS);
    });
    afterEach(() => {
      PRICES[KRW.id] = { '2026-11-06': '4000.000000' };
      for (const date of Object.keys(USD_BARS)) {
        delete PRICES[USD.id][date];
      }
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('시작일 전 매수분은 시작 종가, 기간 중 매수분은 원금을 기준으로 하고 from·to 당일 매도를 넣는다', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        // from 당일 매도: 145 − 110(03-02 종가)
        sold(KRW.id, '2026-01-02', '2026-03-03', { salePrice: '145.000000' }),
        // to 당일 매도, 기간 중 매수: 160 − 100
        sold(KRW.id, '2026-03-03', '2026-03-05', { salePrice: '160.000000' }),
        // 당일 매수매도: 90 − 100
        sold(KRW.id, '2026-03-04', '2026-03-04', { salePrice: '90.000000' }),
        // 기간 밖: from 전날, to 다음 날(이건 보유분)
        sold(KRW.id, '2026-01-02', '2026-03-02', { salePrice: '999.000000' }),
        sold(KRW.id, '2026-01-02', '2026-03-06', { salePrice: '999.000000' }),
        // 출고
        sold(KRW.id, '2026-01-02', '2026-03-04', { saleKind: 'TRANSFER_OUT' }),
      ]);

      const { total } = await totalOf('2026-03-03', '2026-03-05');

      // 보유분 110 → 140, 매매손익 35 + 60 − 10
      expect(total).toMatchObject({
        baseAmount: '110',
        evaluationAmount: '140',
        realizedProfit: '85',
        estimatedSaleCount: 0,
        missingSaleCount: 0,
        principalAmount: '25',
        profit: '115',
        afterTaxProfit: '115',
        returnRate: '460.00',
      });
    });

    it('기간을 어디서 나눠도 수익금 합이 전체 기간 수익금과 같다 (전량·일부 매도, 분할, 추정 포함)', async () => {
      splits[KRW.id] = [splitOf('2026-03-04', '1.000000', '2.000000')];
      PRICES[KRW.id] = {
        '2026-03-02': '110.000000',
        '2026-03-03': '130.000000',
        '2026-03-04': '62.000000',
        '2026-03-05': '70.000000',
        '2026-03-06': '75.000000',
      };
      purchaseDateBalanceRepository.find.mockResolvedValue([
        { ...sold(KRW.id, '2026-01-02', null), amount: '7.000000' },
        // 분할 뒤에 판 행 (매도일 기준 6주 × 50원으로 다시 저장됨)
        { ...sold(KRW.id, '2026-01-02', '2026-03-05', { basisDate: '2026-03-05', salePrice: '71.000000' }), amount: '6.000000', price: '50.000000' },
        // 분할 전 매도(추정), 분할일 당일 매도(매도일 기준 저장, 추정)
        sold(KRW.id, '2026-01-02', '2026-03-03'),
        { ...sold(KRW.id, '2026-03-03', '2026-03-04', { basisDate: '2026-03-04' }), amount: '2.000000', price: '64.000000' },
        // 분할 뒤 당일 매수매도
        sold(KRW.id, '2026-03-05', '2026-03-05', { salePrice: '72.000000' }),
      ]);
      const dates = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'];
      const profitOf = async (from: string | undefined, to: string) =>
        Number((await totalOf(from, to)).total.profit);

      const whole = await profitOf(undefined, '2026-03-06');
      for (let i = 0; i < dates.length - 1; i++) {
        const parts =
          (await profitOf(undefined, dates[i])) + (await profitOf(dates[i + 1], '2026-03-06'));
        expect(parts, dates[i]).toBe(whole);
      }
      // 14주 × 75 − 700 | 6 × 71 − 300 | 130 − 100 | 2 × 62 − 128 | 72 − 100
      expect(whole).toBe(350 + 126 + 30 - 4 - 28);
    });

    it('USD: 저장된 매도 환율·없으면 매도일 환율로 환산하고, 기간을 나눠도 합이 같다', async () => {
      securityRepository.findBy.mockResolvedValue([USD]);
      purchaseDateBalanceRepository.find.mockResolvedValue([
        // 108 × 1460 − 100 × 1400
        sold(USD.id, '2026-01-02', '2026-02-05', { salePrice: '108.000000', saleExchangeRate: '1460.000000' }),
        // 추정 104(02-05 종가) × 1450 − 100 × 1400
        sold(USD.id, '2026-01-02', '2026-02-10'),
      ]);
      const profitOf = async (from: string | undefined, to: string) =>
        Number((await totalOf(from, to)).total.profit);

      const { items, total } = await totalOf(undefined, '2026-02-10');
      expect(items).toHaveLength(1);
      expect(total).toMatchObject({ realizedProfit: '28480', estimatedSaleCount: 1, returnRate: null });
      // 02-04(수) | 02-05(목)로 나눔
      expect((await profitOf(undefined, '2026-02-04')) + (await profitOf('2026-02-05', '2026-02-10'))).toBe(28480);
    });

    it('판 종목만 있어도 목록에 나오고 evaluation 합계·보유 환율 필드는 그대로다', async () => {
      securityRepository.findBy.mockResolvedValue([USD]);
      purchaseDateBalanceRepository.find.mockResolvedValue([
        sold(USD.id, '2026-01-02', '2026-02-05', { salePrice: '90.000000' }),
      ]);

      const result = await service.getPeriodReturn(user, { from: '2026-02-04', to: '2026-02-10' });

      expect(result.evaluation.total).toMatchObject({ baseAmount: '0', evaluationAmount: '0', profit: '0' });
      expect(result.startExchangeRate).toBeNull();
      expect(result.startExchangeRateDate).toBeNull();
      expect(result.exchangeRate).toBeNull();
      // 02-02 종가는 02-04 시작의 시작 종가: 90 × 1450 − 105 × 1450
      expect(result.total.items[0]).toMatchObject({ securityId: USD.id, realizedProfit: '-21750', returnRate: null });
    });

    it('종가나 환율이 없는 매도는 404 대신 빼고 건수로 알린다', async () => {
      securityRepository.findBy.mockResolvedValue([KRW, USD]);
      purchaseDateBalanceRepository.find.mockResolvedValue([
        sold(KRW.id, '2025-12-01', '2025-12-10'),
        // 매수 환율 없음(첫 환율 이전)
        sold(USD.id, '2025-12-01', '2026-02-05', { salePrice: '90.000000' }),
      ]);

      expect((await totalOf(undefined, '2026-03-05')).total).toMatchObject({
        realizedProfit: '0',
        estimatedSaleCount: 0,
        missingSaleCount: 2,
      });
    });

    it('기간 중 팔기만 한 종목의 배당 누계는 합계의 누계에 넣지 않는다', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        sold(KRW.id, '2026-01-02', '2026-03-04', { salePrice: '120.000000' }),
        sold(SOLD.id, '2026-01-02', null),
      ]);
      dividendHistoryCalculator.calculate.mockResolvedValue({
        months: [{ items: [{ securityId: KRW.id, paymentDate: '2026-02-10', usdAmount: null, krwAmount: '10', afterTaxUsdAmount: null, afterTaxKrwAmount: '8' }] }],
      });

      const { total } = await totalOf('2026-03-03', '2026-03-05');

      expect(total).toMatchObject({ realizedProfit: '10', cumulativeAfterTaxDividendAmount: '0' });
    });
  });

  describe('from·to 생략', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('from을 생략하면 처음부터: 시작 종가·환율을 조회하지 않고 기준금액 = 원금, 응답 from은 null', async () => {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2025-04-01', '1.000000', '40000.000000'),
      ]);
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

      const result = await service.getPeriodReturn(
        { id: 1, rules: [] },
        { to: '2026-11-23' },
      );

      expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
        { id: 1, rules: [] },
        { to: '2026-11-23' },
        expect.any(Array),
      );
      // 평가 종가 한 번만 조회 (시작 종가 없음)
      expect(dailySecurityRepository.findOne).toHaveBeenCalledTimes(1);
      expect(result.from).toBeNull();
      expect(result.to).toBe('2026-11-23');
      expect(result.startExchangeRate).toBeNull();
      expect(result.evaluation.items[0]).toMatchObject({
        krwPurchaseAmount: '40000',
        krwBaseAmount: '40000',
        // 처음부터면 기존 보유분 없이 전부 기간 중 매수분
        krwHeldBaseAmount: '0',
        krwBoughtBaseAmount: '40000',
        krwEvaluationAmount: '140000',
        startClosingPrice: null,
      });
      expect(result.total.total.profit).toBe('100000');
    });

    it('to를 생략하면 오늘(Asia/Seoul)로 평가하고 응답 to에 그 날짜를 준다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      // 2026-11-23 21:00 KST (장 마감 후)
      vi.setSystemTime(new Date('2026-11-23T12:00:00Z'));
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(SOLD.id, '2025-04-01', '1.000000', '40000.000000'),
      ]);
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

      const result = await service.getPeriodReturn(
        { id: 1, rules: [] },
        { from: '2026-11-23' },
      );

      expect(dividendHistoryCalculator.calculate).toHaveBeenCalledWith(
        { id: 1, rules: [] },
        { to: '2026-11-23' },
        expect.any(Array),
      );
      expect(result.from).toBe('2026-11-23');
      expect(result.to).toBe('2026-11-23');
      expect(result.evaluation.items[0]).toMatchObject({
        krwBaseAmount: '190000',
        krwEvaluationAmount: '140000',
      });
      expect(result.total.total.profit).toBe('-50000');
    });
  });

  describe('분할', () => {
    afterEach(() => {
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('기간 중 10:1 분할이 있어도 시작 평가는 분할 전, 종료 평가는 분할 후 수량으로 계산한다', async () => {
      splits[KRW.id] = [splitOf('2026-06-01')];
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW.id, '2025-01-02', '10.000000', '30000.000000'),
      ]);
      const closing: Record<string, string> = {
        '2025-12-30': '40000.000000',
        '2026-11-06': '4400.000000',
      };
      dailySecurityRepository.findOne.mockImplementation(
        ({ where }: { where: { date?: { value: string } } }) => {
          const date = where.date && where.date.value < '2026-11-06' ? '2025-12-30' : '2026-11-06';
          return Promise.resolve({ id: KRW.id, date, closingPrice: closing[date] });
        },
      );
      dividendHistoryCalculator.calculate.mockResolvedValue({ months: [] });

      const result = await service.getPeriodReturn(
        { id: 1, rules: [] },
        { from: '2026-01-02', to: '2026-11-06' },
      );

      const item = result.evaluation.items.find(({ securityId }) => securityId === KRW.id);
      expect(item).toMatchObject({
        quantity: '100',
        startClosingPrice: '40000',
        closingPrice: '4400',
        krwPurchaseAmount: '300000',
        krwBaseAmount: '400000',
        krwEvaluationAmount: '440000',
        profit: '40000',
        returnRate: '10.00',
      });
    });
  });
});
