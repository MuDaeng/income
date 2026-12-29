import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AccountType,
  Currency,
  DailyExchangeRate,
  DailyPriceReader,
  DailySecurity,
  ExchangeRateReader,
  HolidayMarket,
  MarketHoliday,
  PurchaseDateBalance,
  SaleKind,
  Security,
  TradingDayReader,
} from '@app/common';
import { PurchaseReader } from '../../../src/balance/purchase.reader.js';
import { CapitalGainsService } from '../../../src/balance/restapi/capital-gains.service.js';
import { SaleReader } from '../../../src/balance/sale.reader.js';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { stockSplitProvider } from '../../security/stock-split-providers.js';
import { ACCOUNT, accountProviders } from '../account-providers.js';

const APPLE = { id: 'US0378331005', symbol: 'AAPL', name: '애플', currency: Currency.USD };
const REALTY = { id: 'US7561091049', symbol: 'O', name: '리얼티인컴', currency: Currency.USD };
const SAMSUNG = { id: 'KR7005930003', symbol: '005930', name: '삼성전자', currency: Currency.KRW };

const row = (
  purchaseDate: string,
  amount: string,
  price: string,
  saleDate: string | null = null,
  values: Partial<PurchaseDateBalance> = {},
) => ({
  securityId: APPLE.id,
  accountId: 1,
  purchaseDate,
  sequence: 1,
  amount,
  price,
  saleDate,
  basisDate: null,
  exchangeRate: null,
  salePrice: null,
  saleExchangeRate: null,
  saleKind: SaleKind.TRADE,
  ...values,
});

describe('CapitalGainsService.getCapitalGains', () => {
  const purchaseDateBalanceRepository = { find: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const dailySecurityRepository = { findOne: vi.fn(), find: vi.fn() };
  const marketHolidayRepository = { findBy: vi.fn() };
  const dailyExchangeRateRepository = { findOne: vi.fn() };
  let service: CapitalGainsService;
  const calculate = (rows: object[], year = 2026) => {
    purchaseDateBalanceRepository.find.mockResolvedValue(rows);
    return service.getCapitalGains({ id: 1, rules: [] }, { year });
  };
  /** 날짜 → 환율. 그날 이전 최근 값을 준다 */
  let rates: Record<string, string>;

  beforeEach(async () => {
    vi.resetAllMocks();
    rates = { '2026-01-01': '1000.000000' };
    const moduleRef = await Test.createTestingModule({
      providers: [
        CapitalGainsService,
        PurchaseReader,
        SaleReader,
        SecurityReader,
        DailyPriceReader,
        ExchangeRateReader,
        TradingDayReader,
        stockSplitProvider(),
        ...accountProviders([
          ACCOUNT,
          { ...ACCOUNT, id: 2 },
          { ...ACCOUNT, id: 3, accountType: AccountType.ISA },
        ]),
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseDateBalanceRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(DailySecurity), useValue: dailySecurityRepository },
        { provide: getRepositoryToken(MarketHoliday), useValue: marketHolidayRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: dailyExchangeRateRepository },
      ],
    }).compile();
    service = moduleRef.get(CapitalGainsService);

    securityRepository.findBy.mockResolvedValue([APPLE, REALTY, SAMSUNG]);
    dailySecurityRepository.findOne.mockResolvedValue(null);
    dailySecurityRepository.find.mockResolvedValue([]);
    marketHolidayRepository.findBy.mockResolvedValue([]);
    dailyExchangeRateRepository.findOne.mockImplementation(
      ({ where }: { where: { date: { value: string } } }) => {
        const date = Object.keys(rates).filter((d) => d <= where.date.value).sort().at(-1);
        return Promise.resolve(date ? { date, closingRate: rates[date] } : null);
      },
    );
  });

  it('선입선출 취득가액과 결제일 환율로 양도차익을 계산하고 연간 합계에 공제·세율을 적용한다', async () => {
    // 매수 결제일 01-06, 매도 결제일 04-03의 환율. 체결일 환율과 저장된 환율은 쓰지 않는다
    rates = { '2026-01-02': '900.000000', '2026-01-06': '1000.000000', '2026-04-01': '1100.000000', '2026-04-03': '1200.000000' };

    const result = await calculate([
      row('2026-01-02', '100.000000', '100.000000'),
      row('2026-03-02', '100.000000', '180.000000', '2026-04-01', {
        exchangeRate: '1.000000', salePrice: '200.000000', saleExchangeRate: '1.000000',
      }),
    ]);

    // 100 × 200 × 1,200 − 100 × 100 × 1,000
    const amounts = { saleAmount: '24000000', acquisitionAmount: '10000000', gain: '14000000', saleCount: 1, estimatedSaleCount: 0, missingSaleCount: 0 };
    expect(result).toEqual({
      year: 2026,
      items: [{ securityId: APPLE.id, symbol: 'AAPL', name: '애플', ...amounts }],
      total: { ...amounts, deduction: '2500000', taxBase: '11500000', estimatedTax: '2530000' },
    });
  });

  it('결제일이 다음 해면 다음 해로 귀속한다', async () => {
    const rows = [row('2026-01-02', '1.000000', '100.000000', '2026-12-31', { salePrice: '200.000000' })];

    expect((await calculate(rows, 2026)).items).toEqual([]);
    expect((await calculate(rows, 2027)).total).toMatchObject({ gain: '100000', saleCount: 1 });
  });

  it('결제일은 미국 거래일로 세고, 연말 폐장일 결제는 그해로 귀속한다', async () => {
    const sold = { salePrice: '200.000000' };
    marketHolidayRepository.findBy.mockImplementation(({ market }: { market: HolidayMarket }) =>
      Promise.resolve(market === HolidayMarket.KR ? [{ date: '2026-12-31' }, { date: '2027-01-01' }] : []),
    );
    // 12-29 체결 → 미국 12-30 → 국내 12-31(주식시장만 폐장)
    const rows = [row('2026-01-02', '1.000000', '100.000000', '2026-12-29', sold)];
    expect((await calculate(rows, 2026)).total.saleCount).toBe(1);

    // 미국이 12-30에 쉬면 12-31 → 01-04
    dailySecurityRepository.find.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(
        where.id === APPLE.id ? [{ date: '2026-12-28' }, { date: '2026-12-29' }, { date: '2026-12-31' }] : [],
      ),
    );
    expect((await calculate(rows, 2026)).total.saleCount).toBe(0);
    expect((await calculate(rows, 2027)).total.saleCount).toBe(1);
  });

  it('종목끼리 손익을 합치고, 일반 계좌가 아닌 매도·출고·국내 종목은 뺀다', async () => {
    const sold = { salePrice: '200.000000' };
    const { items, total } = await calculate([
      row('2026-01-02', '1.000000', '100.000000', '2026-04-01', sold),
      row('2026-01-02', '1.000000', '500.000000', '2026-04-01', { ...sold, securityId: REALTY.id }),
      row('2026-01-02', '1.000000', '1.000000', '2026-04-01', { ...sold, accountId: 3 }),
      row('2026-01-02', '1.000000', '1.000000', '2026-04-01', { accountId: 2, saleKind: SaleKind.TRANSFER_OUT }),
      row('2026-01-02', '1.000000', '1.000000', '2026-04-01', { ...sold, securityId: SAMSUNG.id }),
    ]);

    expect(items.map(({ symbol, gain }) => [symbol, gain])).toEqual([['AAPL', '100000'], ['O', '-300000']]);
    expect(total).toMatchObject({ gain: '-200000', deduction: '0', taxBase: '0', estimatedTax: '0', saleCount: 2 });
  });

  it('취득분은 계좌마다 따로 배정한다', async () => {
    const { total } = await calculate([
      row('2026-01-02', '1.000000', '100.000000'),
      row('2026-02-02', '1.000000', '150.000000', '2026-04-01', { accountId: 2, salePrice: '200.000000' }),
    ]);

    expect(total.acquisitionAmount).toBe('150000');
  });

  it('매도가가 없으면 매도일 종가로 추정하고, 종가나 환율을 모르면 빼고 건수로 알린다', async () => {
    dailySecurityRepository.findOne.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === APPLE.id ? { id: APPLE.id, date: '2026-04-01', closingPrice: '120.000000' } : null),
    );

    const { total } = await calculate([
      row('2026-01-02', '1.000000', '100.000000', '2026-04-01'),
      // 종가 없음
      row('2026-01-02', '1.000000', '100.000000', '2026-04-01', { securityId: REALTY.id }),
      // 매수 결제일 환율도 저장된 환율도 없음
      row('2025-06-02', '1.000000', '100.000000', '2026-04-01', { accountId: 2, salePrice: '200.000000' }),
    ]);

    expect(total).toMatchObject({ gain: '20000', saleCount: 3, estimatedSaleCount: 1, missingSaleCount: 2 });
  });

  it('결제일 이전 환율이 없으면 저장된 환율을 쓴다', async () => {
    const { total } = await calculate([
      row('2025-06-02', '1.000000', '100.000000', '2026-04-01', { exchangeRate: '900.000000', salePrice: '200.000000' }),
    ]);

    expect(total).toMatchObject({ saleAmount: '200000', acquisitionAmount: '90000' });
  });

  it('year를 생략하면 올해이고, 판 것이 없으면 0', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T15:30:00Z'), toFake: ['Date'] });
    purchaseDateBalanceRepository.find.mockResolvedValue([]);

    const result = await service.getCapitalGains({ id: 1, rules: [] }, {});
    vi.useRealTimers();

    expect(result).toEqual({
      year: 2027,
      items: [],
      total: { saleAmount: '0', acquisitionAmount: '0', gain: '0', deduction: '0', taxBase: '0', estimatedTax: '0', saleCount: 0, estimatedSaleCount: 0, missingSaleCount: 0 },
    });
  });
});
