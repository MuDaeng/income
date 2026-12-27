import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Between, In, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import {
  AccountType,
  Currency,
  DailyExchangeRate,
  Dividend,
  DividendType,
  PurchaseDateBalance,
  Security,
  TaxFreeDividend,
} from '@app/common';
import { SecurityReader } from '../../src/security/security.reader.js';
import { SecurityRefresher } from '../../src/security/security.refresher.js';
import { splitOf, stockSplitProvider } from '../security/stock-split-providers.js';
import {
  DividendHistoryCalculator,
  needsRefresh,
} from '../../src/balance/dividend-history.calculator.js';
import { PurchaseReader } from '../../src/balance/purchase.reader.js';
import { ExchangeRateReader } from '../../src/security/exchange-rate.reader.js';
import { TaxFreeDividendReader } from '../../src/security/tax-free-dividend.reader.js';
import { ACCOUNT, accountProviders } from './account-providers.js';

// 1: 일반(과세), 2: ISA(비과세)
const ACCOUNTS = [ACCOUNT, { ...ACCOUNT, id: 2, accountType: AccountType.ISA }];

const KRW_SECURITY = { id: 'KR7005930003', name: '삼성전자', currency: Currency.KRW };
const USD_SECURITY = { id: 'US0378331005', name: 'Apple', currency: Currency.USD };

const purchase = (
  securityId: string,
  purchaseDate: string,
  amount: string,
  saleDate: string | null = null,
  accountId = 1,
) => ({ securityId, purchaseDate, amount, saleDate, accountId, price: '1.000000', sequence: 1 });

describe('DividendHistoryCalculator.calculate', () => {
  /** 종목 id별 분할. 분할 테스트에서만 채운다 */
  const splits: Record<string, ReturnType<typeof splitOf>[]> = {};
  const purchaseDateBalanceRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dividendRepository = { find: vi.fn() };
  const dailyExchangeRateRepository = { findOne: vi.fn() };
  const taxFreeDividendRepository = { find: vi.fn() };
  const securityRefresher = { refresh: vi.fn() };
  let service: DividendHistoryCalculator;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        stockSplitProvider(splits),
        SecurityReader,
        DividendHistoryCalculator,
        PurchaseReader,
        ExchangeRateReader,
        TaxFreeDividendReader,
        {
          provide: getRepositoryToken(TaxFreeDividend),
          useValue: taxFreeDividendRepository,
        },
        {
          provide: getRepositoryToken(PurchaseDateBalance),
          useValue: purchaseDateBalanceRepository,
        },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(Dividend), useValue: dividendRepository },
        {
          provide: getRepositoryToken(DailyExchangeRate),
          useValue: dailyExchangeRateRepository,
        },
        { provide: SecurityRefresher, useValue: securityRefresher },
        ...accountProviders(ACCOUNTS),
      ],
    }).compile();
    service = moduleRef.get(DividendHistoryCalculator);
    securityRepository.findBy.mockResolvedValue([KRW_SECURITY, USD_SECURITY]);
    taxFreeDividendRepository.find.mockResolvedValue([]);
  });

  it('보유했던 종목이 없으면 빈 내역을 돌려준다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T12:00:00+09:00'));
    const result = await service.calculate({ id: 1, rules: [] }, {});
    vi.useRealTimers();

    // to를 생략하면 응답 to는 오늘 (조회 범위는 그대로 끝까지)
    expect(result).toEqual({
      from: null,
      to: '2026-04-20',
      total: {
        krwAmount: '0',
        usdAmount: '0.000000',
        usdKrwAmount: '0',
        totalKrwAmount: '0',
        afterTaxKrwAmount: '0',
        afterTaxUsdAmount: '0.000000',
        afterTaxUsdKrwAmount: '0',
        afterTaxTotalKrwAmount: '0',
      },
      months: [],
      scheduled: { total: expect.objectContaining({ totalKrwAmount: '0' }), items: [] },
    });
    expect(dividendRepository.find).not.toHaveBeenCalled();
    expect(securityRefresher.refresh).not.toHaveBeenCalled();
  });

  it('accountId를 주면 그 계좌 매수분만으로 보유 수량을 계산하고, 없으면 전체', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([]);

    await service.calculate({ id: 1, rules: [] }, { accountId: 2 });
    await service.calculate({ id: 1, rules: [] }, {});

    expect(purchaseDateBalanceRepository.find.mock.calls).toEqual([
      [{ where: { userId: 1, accountId: 2 } }],
      [{ where: { userId: 1 } }],
    ]);
  });

  it('호출한 쪽이 매수분을 넘기면 다시 조회하지 않고, 직접 조회했을 때와 같은 결과를 낸다', async () => {
    const purchases = [
      purchase(KRW_SECURITY.id, '2026-01-02', '10.000000'),
      purchase(KRW_SECURITY.id, '2026-01-02', '3.000000', '2026-02-01', 2),
    ];
    purchaseDateBalanceRepository.find.mockResolvedValue(purchases);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', exDividendDate: '2026-03-30', paymentDate: '2026-04-20', amount: '361.000000', type: DividendType.MONEY },
    ]);

    const fetched = await service.calculate({ id: 1, rules: [] }, { to: '2026-06-30' });
    const passed = await service.calculate(
      { id: 1, rules: [] },
      { to: '2026-06-30' },
      purchases as PurchaseDateBalance[],
    );

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledTimes(1);
    expect(passed).toEqual(fetched);
    expect(passed.total.krwAmount).toBe('3610');
  });

  it('refresh false면 원천 갱신 없이 저장된 배당으로 계산한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW_SECURITY.id, '2026-01-02', '10.000000'),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', exDividendDate: '2026-03-30', paymentDate: '2026-04-20', amount: '361.000000', type: DividendType.MONEY },
    ]);

    const result = await service.calculate(
      { id: 1, rules: [] },
      { to: '2026-06-30' },
      undefined,
      false,
    );

    expect(securityRefresher.refresh).not.toHaveBeenCalled();
    expect(result.total.krwAmount).toBe('3610');
  });

  it('배당락일이 없는 예전 행은 기준일 보유 수량 × 주당 배당금으로 계산하고 USD는 지급일 이전 최근 환율로 환산해 월별로 묶는다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      // 기준일 당일 매수 → 포함
      purchase(KRW_SECURITY.id, '2026-03-31', '10.000000'),
      // 기준일 이전 매수, 기준일 당일 매도 → 제외
      purchase(KRW_SECURITY.id, '2026-01-02', '5.000000', '2026-03-31'),
      // 기준일 이후 매도 → 포함
      purchase(KRW_SECURITY.id, '2026-01-02', '3.000000', '2026-04-01'),
      purchase(USD_SECURITY.id, '2026-01-02', '2.500000'),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-20', amount: '361.000000', type: DividendType.MONEY },
      { id: USD_SECURITY.id, noticeDate: '2026-05-11', paymentDate: '2026-05-16', amount: '0.260000', type: DividendType.MONEY },
      // 기준일에 보유하지 않음 → 제외
      { id: KRW_SECURITY.id, noticeDate: '2025-12-31', paymentDate: '2026-04-21', amount: '100.000000', type: DividendType.MONEY },
    ]);
    // 2026-05-16(토) → 직전 금요일 환율
    dailyExchangeRateRepository.findOne.mockResolvedValue({
      date: '2026-05-15',
      currency: Currency.USD,
      closingRate: '1400.500000',
    });

    const result = await service.calculate(
      { id: 1, rules: [] },
      { from: '2026-04-01', to: '2026-06-30' },
    );

    // 배당을 읽기 전에 보유했던 종목마다 온라인 갱신
    expect(securityRefresher.refresh.mock.calls).toEqual([
      [KRW_SECURITY],
      [USD_SECURITY],
    ]);
    expect(securityRefresher.refresh.mock.invocationCallOrder[1]).toBeLessThan(
      dividendRepository.find.mock.invocationCallOrder[0],
    );
    expect(dividendRepository.find).toHaveBeenCalledWith({
      where: {
        id: In([KRW_SECURITY.id, USD_SECURITY.id]),
        type: DividendType.MONEY,
        paymentDate: Between('2026-04-01', '2026-06-30'),
      },
      order: { paymentDate: 'ASC', id: 'ASC' },
    });
    expect(dailyExchangeRateRepository.findOne).toHaveBeenCalledWith({
      where: { currency: Currency.USD, date: LessThanOrEqual('2026-05-16') },
      order: { date: 'DESC' },
    });
    expect(result.from).toBe('2026-04-01');
    expect(result.to).toBe('2026-06-30');
    expect(result.months).toEqual([
      {
        month: '2026-04',
        // 세금 4693 × 15.4% = 722.722 → 722
        summary: { krwAmount: '4693', usdAmount: '0.000000', usdKrwAmount: '0', totalKrwAmount: '4693', afterTaxKrwAmount: '3971', afterTaxUsdAmount: '0.000000', afterTaxUsdKrwAmount: '0', afterTaxTotalKrwAmount: '3971' },
        items: [
          {
            securityId: KRW_SECURITY.id,
            name: '삼성전자',
            currency: Currency.KRW,
            noticeDate: '2026-03-31',
            exDividendDate: null,
            paymentDate: '2026-04-20',
            perShareAmount: '361',
            quantity: '13',
            amount: '4693',
            taxAmount: '722',
            taxFree: false,
            afterTaxAmount: '3971',
            afterTaxUsdAmount: null,
            afterTaxKrwAmount: '3971',
            usdAmount: null,
            krwAmount: '4693',
            exchangeRate: null,
            exchangeRateDate: null,
          },
        ],
      },
      {
        month: '2026-05',
        // 0.65 × 1400.5 = 910.325 → 910
        // 세금 0.65 × 15% = 0.0975, 세후 0.5525 × 1400.5 = 773.77 → 773
        summary: { krwAmount: '0', usdAmount: '0.650000', usdKrwAmount: '910', totalKrwAmount: '910', afterTaxKrwAmount: '0', afterTaxUsdAmount: '0.552500', afterTaxUsdKrwAmount: '773', afterTaxTotalKrwAmount: '773' },
        items: [
          {
            securityId: USD_SECURITY.id,
            name: 'Apple',
            currency: Currency.USD,
            noticeDate: '2026-05-11',
            exDividendDate: null,
            paymentDate: '2026-05-16',
            perShareAmount: '0.260000',
            quantity: '2.500000',
            amount: '0.650000',
            taxAmount: '0.097500',
            taxFree: false,
            afterTaxAmount: '0.552500',
            afterTaxUsdAmount: '0.552500',
            afterTaxKrwAmount: '773',
            usdAmount: '0.650000',
            krwAmount: '910',
            exchangeRate: '1400.5',
            exchangeRateDate: '2026-05-15',
          },
        ],
      },
    ]);
    expect(result.total).toEqual({
      krwAmount: '4693',
      usdAmount: '0.650000',
      usdKrwAmount: '910',
      totalKrwAmount: '5603',
      afterTaxKrwAmount: '3971',
      afterTaxUsdAmount: '0.552500',
      afterTaxUsdKrwAmount: '773',
      afterTaxTotalKrwAmount: '4744',
    });
  });

  it('배당락일이 있으면 락일 전날까지 매수하고 락일 이후(당일 포함) 매도한 수량으로 계산한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      // 락일 전날 매수 → 포함
      purchase(KRW_SECURITY.id, '2025-12-26', '10.000000'),
      // 락일 당일 매수 → 제외 (기준일 이전이지만 받지 못함)
      purchase(KRW_SECURITY.id, '2025-12-29', '7.000000'),
      // 락일 당일 매도 → 포함 (기준일 전에 팔았지만 받음)
      purchase(KRW_SECURITY.id, '2025-01-02', '3.000000', '2025-12-29'),
      // 락일 전날 매도 → 제외
      purchase(KRW_SECURITY.id, '2025-01-02', '5.000000', '2025-12-26'),
    ]);
    dividendRepository.find.mockResolvedValue([
      {
        id: KRW_SECURITY.id,
        noticeDate: '2025-12-31',
        exDividendDate: '2025-12-29',
        paymentDate: '2026-04-20',
        amount: '100.000000',
        type: DividendType.MONEY,
      },
    ]);

    const result = await service.calculate({ id: 1, rules: [] }, {});

    expect(result.months[0].items[0]).toMatchObject({
      noticeDate: '2025-12-31',
      exDividendDate: '2025-12-29',
      quantity: '13',
      amount: '1300',
    });
  });

  it('환율이 없으면 원화 환산은 null이고 합계에서 빠진다. 기간이 한쪽만 있으면 그쪽만 제한한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(USD_SECURITY.id, '2026-01-02', '1.000000'),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: USD_SECURITY.id, noticeDate: '2026-02-09', paymentDate: '2026-02-12', amount: '0.250000', type: DividendType.MONEY },
    ]);
    dailyExchangeRateRepository.findOne.mockResolvedValue(null);

    const result = await service.calculate({ id: 1, rules: [] }, { from: '2026-01-01' });

    expect(dividendRepository.find.mock.calls[0][0].where.paymentDate).toEqual(
      MoreThanOrEqual('2026-01-01'),
    );
    expect(result.months[0].items[0]).toMatchObject({
      usdAmount: '0.250000',
      krwAmount: null,
      afterTaxUsdAmount: '0.212500',
      afterTaxKrwAmount: null,
      exchangeRate: null,
      exchangeRateDate: null,
    });
    expect(result.total).toEqual({
      krwAmount: '0',
      usdAmount: '0.250000',
      usdKrwAmount: '0',
      totalKrwAmount: '0',
      afterTaxKrwAmount: '0',
      afterTaxUsdAmount: '0.212500',
      afterTaxUsdKrwAmount: '0',
      afterTaxTotalKrwAmount: '0',
    });
  });

  it('USD 배당 한 건이 0.01달러 미만이면 지급되지 않은 것으로 빼고, 정확히 0.01달러는 지급한다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T12:00:00+09:00'));
    try {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(USD_SECURITY.id, '2026-01-02', '0.100000'),
      ]);
      dividendRepository.find.mockResolvedValue([
        // 0.099999 × 0.1 = 0.0099999 → 0.009999 (< 0.01) → 제외
        { id: USD_SECURITY.id, noticeDate: '2026-02-09', paymentDate: '2026-02-12', amount: '0.099999', type: DividendType.MONEY },
        // 0.1 × 0.1 = 0.01 → 지급
        { id: USD_SECURITY.id, noticeDate: '2026-03-09', paymentDate: '2026-03-12', amount: '0.100000', type: DividendType.MONEY },
        // 지급 예정도 0.01 미만이면 제외
        { id: USD_SECURITY.id, noticeDate: '2026-05-09', paymentDate: '2026-05-12', amount: '0.050000', type: DividendType.MONEY },
      ]);
      dailyExchangeRateRepository.findOne.mockResolvedValue({
        date: '2026-03-12',
        currency: Currency.USD,
        closingRate: '1400.000000',
      });

      const result = await service.calculate({ id: 1, rules: [] }, {});

      expect(result.months.flatMap((m) => m.items).map((i) => [i.paymentDate, i.amount])).toEqual([
        ['2026-03-12', '0.010000'],
      ]);
      expect(result.total).toMatchObject({ usdAmount: '0.010000' });
      expect(result.scheduled.items).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('USD 1센트 기준은 계좌별로 따져, 미만인 계좌의 수량만 뺀다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      // 계좌 1: 0.1주 → 0.01달러 지급
      purchase(USD_SECURITY.id, '2026-01-02', '0.100000', null, 1),
      // 계좌 2: 0.03 + 0.02 = 0.05주 → 0.005달러 → 미지급 (합치면 0.015달러지만 계좌별로 판정)
      purchase(USD_SECURITY.id, '2026-01-02', '0.030000', null, 2),
      purchase(USD_SECURITY.id, '2026-01-05', '0.020000', null, 2),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: USD_SECURITY.id, noticeDate: '2026-03-09', paymentDate: '2026-03-12', amount: '0.100000', type: DividendType.MONEY },
    ]);
    dailyExchangeRateRepository.findOne.mockResolvedValue({
      date: '2026-03-12',
      currency: Currency.USD,
      closingRate: '1400.000000',
    });

    const result = await service.calculate({ id: 1, rules: [] }, {});

    expect(result.months[0].items[0]).toMatchObject({ quantity: '0.100000', amount: '0.010000' });
  });

  it('계좌마다 1센트 미만이면 합계가 1센트 이상이어도 제외한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(USD_SECURITY.id, '2026-01-02', '0.050000', null, 1),
      purchase(USD_SECURITY.id, '2026-01-02', '0.050000', null, 2),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: USD_SECURITY.id, noticeDate: '2026-03-09', paymentDate: '2026-03-12', amount: '0.100000', type: DividendType.MONEY },
    ]);

    const result = await service.calculate({ id: 1, rules: [] }, {});

    expect(result.months).toEqual([]);
  });

  it('KRW 배당은 금액이 작아도 그대로 지급한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW_SECURITY.id, '2026-01-02', '1.000000', null, 2),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-20', amount: '1.000000', type: DividendType.MONEY },
    ]);

    const result = await service.calculate({ id: 1, rules: [] }, {});

    expect(result.months[0].items[0]).toMatchObject({ amount: '1' });
  });

  it('기간이 없으면 지급일 조건 없이 전체를 조회한다', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW_SECURITY.id, '2026-01-02', '1.000000'),
    ]);
    dividendRepository.find.mockResolvedValue([]);

    await service.calculate({ id: 1, rules: [] }, {});

    expect(dividendRepository.find.mock.calls[0][0].where).not.toHaveProperty('paymentDate');
  });

  it('세금은 일반 계좌 매수분에만 매기고, ISA 등 비과세 계좌 매수분은 세후 = 세전', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW_SECURITY.id, '2026-01-02', '10.000000', null, 1),
      purchase(KRW_SECURITY.id, '2026-01-05', '30.000000', null, 2),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-20', amount: '361.000000', type: DividendType.MONEY },
    ]);

    const result = await service.calculate({ id: 1, rules: [] }, {});

    // 세전 361 × 40 = 14440, 세금은 일반 10주분 3610 × 15.4% = 555.94 → 555
    expect(result.months[0].items[0]).toMatchObject({
      quantity: '40',
      amount: '14440',
      taxAmount: '555',
      afterTaxAmount: '13885',
      afterTaxKrwAmount: '13885',
    });
    expect(result.total).toMatchObject({
      totalKrwAmount: '14440',
      afterTaxTotalKrwAmount: '13885',
    });
  });

  it('비과세 계좌만 보유하면 세금 0', async () => {
    purchaseDateBalanceRepository.find.mockResolvedValue([
      purchase(KRW_SECURITY.id, '2026-01-02', '10.000000', null, 2),
    ]);
    dividendRepository.find.mockResolvedValue([
      { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-20', amount: '361.000000', type: DividendType.MONEY },
    ]);

    const result = await service.calculate({ id: 1, rules: [] }, {});

    expect(result.months[0].items[0]).toMatchObject({
      amount: '3610',
      taxAmount: '0',
      afterTaxAmount: '3610',
    });
  });

  it('배당 기준일이 비과세(감액배당) 지정 기간이면 일반 계좌여도 세금 0, 지급일과 상관없이 기준일 밖은 과세', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00+09:00'));
    try {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW_SECURITY.id, '2025-01-02', '10.000000', null, 1),
      ]);
      dividendRepository.find.mockResolvedValue([
        // 기간 전 → 과세
        { id: KRW_SECURITY.id, noticeDate: '2025-11-10', paymentDate: '2025-11-28', amount: '100.000000', type: DividendType.MONEY },
        // 시작일 당일 기준일 → 지급은 다음 해여도 비과세
        { id: KRW_SECURITY.id, noticeDate: '2025-12-31', paymentDate: '2026-04-08', amount: '100.000000', type: DividendType.MONEY },
        // 기준일이 시작일 전날 → 지급일이 기간 안이어도 과세
        { id: KRW_SECURITY.id, noticeDate: '2025-12-30', paymentDate: '2026-04-10', amount: '100.000000', type: DividendType.MONEY },
        // 마지막 날 당일 기준일 → 지급일이 마지막 날 뒤여도 비과세
        { id: KRW_SECURITY.id, noticeDate: '2026-05-11', paymentDate: '2026-05-29', amount: '100.000000', type: DividendType.MONEY },
        // 기간 뒤 → 과세
        { id: KRW_SECURITY.id, noticeDate: '2026-08-10', paymentDate: '2026-08-31', amount: '100.000000', type: DividendType.MONEY },
      ]);
      taxFreeDividendRepository.find.mockResolvedValue([
        { id: KRW_SECURITY.id, fromDate: '2025-12-31', toDate: '2026-05-11', memo: null },
        // 다른 종목의 지정은 영향 없음
        { id: 'KR7316140003', fromDate: '2020-01-01', toDate: null, memo: null },
      ]);

      const result = await service.calculate({ id: 1, rules: [] }, {});

      expect(
        result.months.flatMap((m) => m.items).map((i) => [i.paymentDate, i.taxFree, i.taxAmount, i.afterTaxAmount]),
      ).toEqual([
        ['2025-11-28', false, '154', '846'],
        ['2026-04-08', true, '0', '1000'],
        ['2026-04-10', false, '154', '846'],
        ['2026-05-29', true, '0', '1000'],
        ['2026-08-31', false, '154', '846'],
      ]);
      expect(result.total).toMatchObject({
        totalKrwAmount: '5000',
        afterTaxTotalKrwAmount: '4538',
      });
      expect(taxFreeDividendRepository.find).toHaveBeenCalledWith({
        where: { id: In([KRW_SECURITY.id]) },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('비과세 지정의 마지막 기준일이 없으면 시작일 이후 기준일인 지급 예정분까지 모두 비과세', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T12:00:00+09:00'));
    try {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW_SECURITY.id, '2025-01-02', '10.000000', null, 1),
      ]);
      dividendRepository.find.mockResolvedValue([
        { id: KRW_SECURITY.id, noticeDate: '2031-02-27', paymentDate: '2031-04-08', amount: '100.000000', type: DividendType.MONEY },
      ]);
      taxFreeDividendRepository.find.mockResolvedValue([
        { id: KRW_SECURITY.id, fromDate: '2026-01-01', toDate: null, memo: null },
      ]);

      const result = await service.calculate({ id: 1, rules: [] }, {});

      expect(result.scheduled.items[0]).toMatchObject({ taxFree: true, taxAmount: '0', afterTaxAmount: '1000' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('지급일이 오늘 이후인 배당은 months·total에서 빼고 scheduled로 따로 돌려준다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T12:00:00+09:00'));
    try {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW_SECURITY.id, '2026-01-02', '10.000000'),
      ]);
      dividendRepository.find.mockResolvedValue([
        // 오늘 지급 → 지급분
        { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-20', amount: '100.000000', type: DividendType.MONEY },
        // 내일 지급 → 예정
        { id: KRW_SECURITY.id, noticeDate: '2026-03-31', paymentDate: '2026-04-21', amount: '50.000000', type: DividendType.MONEY },
      ]);

      const result = await service.calculate({ id: 1, rules: [] }, {});

      expect(result.months.flatMap((m) => m.items).map((i) => i.paymentDate)).toEqual(['2026-04-20']);
      expect(result.total).toMatchObject({ totalKrwAmount: '1000', afterTaxTotalKrwAmount: '846' });
      expect(result.scheduled.items.map((i) => [i.paymentDate, i.amount])).toEqual([['2026-04-21', '500']]);
      expect(result.scheduled.total).toMatchObject({ totalKrwAmount: '500', afterTaxTotalKrwAmount: '423' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('전량 매도 후 1년이 지난 종목은 온라인 갱신하지 않지만 저장된 과거 배당은 계산한다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T12:00:00+09:00'));
    try {
      purchaseDateBalanceRepository.find.mockResolvedValue([
        // KRW: 2025-04-19 전량 매도 (1년 지남) → 갱신 안 함
        purchase(KRW_SECURITY.id, '2024-01-02', '10.000000', '2025-04-19'),
        // USD: 보유 중 → 갱신
        purchase(USD_SECURITY.id, '2026-01-02', '1.000000'),
      ]);
      dividendRepository.find.mockResolvedValue([
        { id: KRW_SECURITY.id, noticeDate: '2024-12-31', exDividendDate: '2024-12-27', paymentDate: '2025-04-18', amount: '361.000000', type: DividendType.MONEY },
      ]);

      const result = await service.calculate({ id: 1, rules: [] }, {});

      expect(securityRefresher.refresh.mock.calls).toEqual([[USD_SECURITY]]);
      expect(dividendRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: In([KRW_SECURITY.id, USD_SECURITY.id]) }),
        }),
      );
      expect(result.total).toMatchObject({ krwAmount: '3610' });
    } finally {
      vi.useRealTimers();
    }
  });

  describe('분할', () => {
    afterEach(() => {
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('배당락일 주식 수 기준 수량으로 계산한다 (배당락일이 분할일이면 분할 후)', async () => {
      splits[KRW_SECURITY.id] = [splitOf('2026-06-01')];
      purchaseDateBalanceRepository.find.mockResolvedValue([
        purchase(KRW_SECURITY.id, '2026-01-02', '10.000000'),
        // 분할 뒤에 팔아 매도일 기준으로 다시 저장된 행도 분할 전 배당에서는 5주
        { ...purchase(KRW_SECURITY.id, '2026-01-02', '50.000000', '2026-06-10'), basisDate: '2026-06-10' },
      ]);
      const row = { id: KRW_SECURITY.id, type: DividendType.MONEY };
      dividendRepository.find.mockResolvedValue([
        { ...row, noticeDate: '2026-04-01', exDividendDate: '2026-03-31', paymentDate: '2026-04-20', amount: '1000.000000' },
        { ...row, noticeDate: '2026-06-02', exDividendDate: '2026-06-01', paymentDate: '2026-06-20', amount: '100.000000' },
        // 배당락일이 없는 예전 행은 기준일로
        { ...row, noticeDate: '2026-05-31', exDividendDate: null, paymentDate: '2026-07-20', amount: '1000.000000' },
      ]);

      const result = await service.calculate({ id: 1, rules: [] }, { to: '2026-12-31' });

      expect(
        result.months.flatMap((month) => month.items).map((item) => [item.paymentDate, item.quantity, item.amount]),
      ).toEqual([
        ['2026-04-20', '15', '15000'],
        ['2026-06-20', '150', '15000'],
        ['2026-07-20', '15', '15000'],
      ]);
    });
  });
});

describe('needsRefresh', () => {
  const TODAY = '2026-04-20';

  it('미매도 매수분이 있으면 true', () => {
    expect(needsRefresh([{ saleDate: '2020-01-02' }, { saleDate: null }], TODAY)).toBe(true);
  });

  it('전량 매도했어도 마지막 매도일이 1년 이내(경계일 포함)면 true', () => {
    expect(needsRefresh([{ saleDate: '2025-04-20' }], TODAY)).toBe(true);
    expect(needsRefresh([{ saleDate: '2026-04-01' }], TODAY)).toBe(true);
  });

  it('마지막 매도일이 1년보다 오래되면 false', () => {
    expect(needsRefresh([{ saleDate: '2025-04-19' }], TODAY)).toBe(false);
  });

  it('여러 매도분 중 가장 늦은 매도일 하나만 1년 이내여도 true', () => {
    expect(
      needsRefresh([{ saleDate: '2020-01-02' }, { saleDate: '2026-01-02' }, { saleDate: '2024-05-01' }], TODAY),
    ).toBe(true);
  });
});
