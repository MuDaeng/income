import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { FindOperator } from 'typeorm';
import {
  Currency,
  DailyExchangeRate,
  Dividend,
  DividendType,
  PurchaseDateBalance,
  Security,
  TaxFreeDividend,
} from '@app/common';
import { DividendForecastCalculator } from '../../../src/balance/dividend-forecast.calculator.js';
import { DividendHistoryCalculator } from '../../../src/balance/dividend-history.calculator.js';
import { PurchaseReader } from '../../../src/balance/purchase.reader.js';
import { DividendForecastService } from '../../../src/balance/restapi/dividend-forecast.service.js';
import { DividendReader } from '../../../src/security/dividend.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { SecurityRefresher } from '../../../src/security/security.refresher.js';
import { TaxFreeDividendReader } from '../../../src/security/tax-free-dividend.reader.js';
import { stockSplitProvider } from '../../security/stock-split-providers.js';
import { accountProviders } from '../account-providers.js';

const KRW = { id: 'KR7476800008', symbol: '476800', name: '리츠', currency: Currency.KRW };
const USD = { id: 'US0378331005', symbol: 'AAPL', name: '애플', currency: Currency.USD };
const USER = { id: 1, rules: [] };

const purchase = (securityId: string, amount: string, saleDate: string | null = null) => ({
  securityId, purchaseDate: '2024-01-02', amount, price: '1000.000000', saleDate, accountId: 1, basisDate: null,
});

const dividend = (id: string, paymentDate: string, amount: string) => ({
  id, paymentDate, noticeDate: paymentDate, exDividendDate: paymentDate, amount,
  type: DividendType.MONEY, special: false,
});

/** 2025-01 ~ 2026-12 매달 15일 지급 */
const MONTHLY = Array.from({ length: 24 }, (_, i) =>
  dividend(KRW.id, new Date(Date.UTC(2025, i, 15)).toISOString().slice(0, 10), '100.000000'),
);

/** 한국 시간 정오를 그 날짜로 */
const setToday = (date: string) => vi.setSystemTime(new Date(`${date}T03:00:00Z`));

describe('DividendForecastService.getDividendForecast', () => {
  const purchaseRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dividendRepository = { find: vi.fn() };
  const exchangeRateRepository = { findOne: vi.fn() };
  const taxFreeRepository = { find: vi.fn() };
  const securityRefresher = { refresh: vi.fn() };
  let service: DividendForecastService;

  /** 저장된 배당. 조회 조건의 종목과 지급일 범위로 거른다 */
  const storeDividends = (rows: ReturnType<typeof dividend>[]) =>
    dividendRepository.find.mockImplementation(
      ({ where }: { where: { id: FindOperator<string>; paymentDate: FindOperator<string> } }) => {
        const ids = where.id.value as unknown as string[];
        const [from, to] = where.paymentDate.value as unknown as [string, string];
        return Promise.resolve(
          rows
            .filter((r) => ids.includes(r.id) && r.paymentDate >= from && r.paymentDate <= to)
            .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate)),
        );
      },
    );

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    const moduleRef = await Test.createTestingModule({
      providers: [
        DividendForecastService,
        DividendForecastCalculator,
        DividendHistoryCalculator,
        PurchaseReader,
        SecurityReader,
        DividendReader,
        ExchangeRateReader,
        TaxFreeDividendReader,
        stockSplitProvider(),
        ...accountProviders(),
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(Dividend), useValue: dividendRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: exchangeRateRepository },
        { provide: getRepositoryToken(TaxFreeDividend), useValue: taxFreeRepository },
        { provide: SecurityRefresher, useValue: securityRefresher },
      ],
    }).compile();
    service = moduleRef.get(DividendForecastService);
    securityRepository.findBy.mockImplementation(({ id }: { id: FindOperator<string> }) =>
      Promise.resolve(
        [KRW, USD].filter((s) => (id.value as unknown as string[]).includes(s.id)),
      ),
    );
    taxFreeRepository.find.mockResolvedValue([]);
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000')]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('이번 달 1일부터 12개월: 이번 달 지급분은 PAID, 나머지는 추정, 합계는 모두 포함', async () => {
    setToday('2026-12-28');
    storeDividends(MONTHLY);

    const result = await service.getDividendForecast(USER, { accountId: 2 });

    expect(purchaseRepository.find.mock.calls).toEqual([
      [{ where: { userId: 1, accountId: 2 } }],
      [{ where: { userId: 1, accountId: 2 } }],
    ]);
    expect(securityRefresher.refresh).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      from: '2026-12',
      to: '2027-11',
      fromDate: '2026-12-01',
      toDate: '2027-11-30',
      total: {
        paidKrwAmount: '1000',
        confirmedKrwAmount: '0',
        estimatedKrwAmount: '11000',
        krwAmount: '12000',
        // 1000 − 154 = 846, 12번
        afterTaxKrwAmount: '10152',
      },
      afterTaxMonthlyAverage: '846',
      excludedSecurities: [],
    });
    expect(result.months.map((m) => [m.month, m.items.length, m.krwAmount])).toEqual(
      ['2026-12', ...Array.from({ length: 11 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`)]
        .map((month) => [month, 1, '1000']),
    );
    expect(result.months[0]).toEqual({
      month: '2026-12',
      paidKrwAmount: '1000',
      confirmedKrwAmount: '0',
      estimatedKrwAmount: '0',
      krwAmount: '1000',
      afterTaxKrwAmount: '846',
      items: [
        {
          securityId: KRW.id,
          symbol: '476800',
          name: '리츠',
          currency: Currency.KRW,
          type: 'PAID',
          paymentDate: '2026-12-15',
          exDividendDate: '2026-12-15',
          dividendPerShare: '100',
          quantity: '10',
          krwAmount: '1000',
          afterTaxKrwAmount: '846',
        },
      ],
    });
  });

  it.each([
    ['2026-12-14', 'CONFIRMED'],
    ['2026-12-15', 'PAID'],
    ['2026-12-16', 'PAID'],
  ])('12월 15일 지급분은 %s에 %s로 한 번만 들어간다', async (today, type) => {
    setToday(today);
    storeDividends(MONTHLY);
    const { months, total } = await service.getDividendForecast(USER, {});
    expect(months[0].items.map((i) => [i.paymentDate, i.type])).toEqual([['2026-12-15', type]]);
    expect(months.map((m) => m.items.length)).toEqual(Array.from({ length: 12 }, () => 1));
    expect(total.krwAmount).toBe('12000');
  });

  it('이번 달에 지급받고 다 판 종목의 PAID도 넣고 추정은 하지 않는다. 배당이 없는 달은 0이다', async () => {
    setToday('2026-12-28');
    purchaseRepository.find.mockResolvedValue([purchase(KRW.id, '10.000000', '2026-12-20')]);
    storeDividends(MONTHLY);
    const { months, total, afterTaxMonthlyAverage } = await service.getDividendForecast(USER, {});
    expect(months).toHaveLength(12);
    expect(months[0].items.map((i) => i.type)).toEqual(['PAID']);
    expect(months[1]).toEqual({
      month: '2027-01',
      paidKrwAmount: '0',
      confirmedKrwAmount: '0',
      estimatedKrwAmount: '0',
      krwAmount: '0',
      afterTaxKrwAmount: '0',
      items: [],
    });
    expect(total).toMatchObject({ paidKrwAmount: '1000', krwAmount: '1000' });
    // 846 / 12 = 70.5
    expect(afterTaxMonthlyAverage).toBe('70');
  });

  it('USD는 PAID면 지급일 환율, 추정이면 최신 환율로 환산하고, 환율이 없으면 404', async () => {
    setToday('2026-12-28');
    purchaseRepository.find.mockResolvedValue([purchase(USD.id, '10.000000')]);
    storeDividends(
      ['2025-12-10', '2026-03-10', '2026-06-10', '2026-09-10', '2026-12-10'].map((date) =>
        dividend(USD.id, date, '1.000000'),
      ),
    );
    exchangeRateRepository.findOne.mockImplementation(
      ({ where }: { where: { date: FindOperator<string> } }) =>
        Promise.resolve({
          date: where.date.value,
          closingRate: where.date.value === '2026-12-10' ? '1300.000000' : '1400.000000',
        }),
    );
    const { months } = await service.getDividendForecast(USER, {});
    expect(months.flatMap((m) => m.items).map((i) => [i.type, i.krwAmount])).toEqual([
      ['PAID', '13000'],
      ['ESTIMATED', '14000'],
      ['ESTIMATED', '14000'],
      ['ESTIMATED', '14000'],
    ]);

    exchangeRateRepository.findOne.mockResolvedValue(null);
    await expect(service.getDividendForecast(USER, {})).rejects.toBeInstanceOf(NotFoundException);
  });
});
