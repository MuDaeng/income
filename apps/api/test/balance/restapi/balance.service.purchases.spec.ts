import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LessThanOrEqual } from 'typeorm';
import {
  Currency,
  DailyExchangeRate,
  DailySecurity,
  PurchaseDateBalance,
  SaleKind,
  Security,
  SecurityCompany,
  User,
  UserBalance,
} from '@app/common';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { SecurityRefresher } from '../../../src/security/security.refresher.js';
import { splitOf, stockSplitProvider } from '../../security/stock-split-providers.js';
import { ACCOUNT, accountProviders } from '../account-providers.js';

// 1: 키움, 2: 토스, 3: 미래에셋, 4: NH (모두 일반 계좌)
const ACCOUNTS = [
  ACCOUNT,
  { ...ACCOUNT, id: 2, securityCompany: SecurityCompany.TOSS },
  { ...ACCOUNT, id: 3, securityCompany: SecurityCompany.MIRAE_ASSET },
  { ...ACCOUNT, id: 4, securityCompany: SecurityCompany.NH_INVESTMENT },
];
const amountOf = (id: number, amount: string) => ({
  accountId: id,
  securityCompany: ACCOUNTS[id - 1].securityCompany,
  accountType: 'NORMAL',
  amount,
});
import { BalanceService } from '../../../src/balance/restapi/balance.service.js';
import { PurchaseRateReader } from '../../../src/balance/purchase-rate.reader.js';
import { SaleReader } from '../../../src/balance/sale.reader.js';
import { PurchaseWriter } from '../../../src/balance/purchase.writer.js';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';
import { purchaseHistorySchema } from '../../../src/balance/restapi/dto/purchase-history.schema.js';

const AAPL = { id: 'US0378331005', symbol: 'AAPL', name: '애플', currency: Currency.USD };
/** 매도하지 않은 행의 매도 필드 */
const UNSOLD = {
  saleKind: null,
  salePrice: null,
  salePriceEstimated: false,
  saleExchangeRate: null,
  saleExchangeRateDate: null,
  realizedProfit: null,
  realizedKrwProfit: null,
  realizedReturnRate: null,
};
const REIT = { id: 'KR7476800008', symbol: '476800', name: '리츠', currency: Currency.KRW };

describe('BalanceService.getPurchases', () => {
  /** 종목 id별 분할. 분할 테스트에서만 채운다 */
  const splits: Record<string, ReturnType<typeof splitOf>[]> = {};
  const purchaseDateBalanceRepository = { find: vi.fn() };
  const securityRepository = { findOneBy: vi.fn() };
  const dailyExchangeRateRepository = { findOne: vi.fn() };
  const dailySecurityRepository = { findOne: vi.fn() };
  let service: BalanceService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        stockSplitProvider(splits),
        SecurityReader,
        BalanceService,
        DailyPriceReader,
        ExchangeRateReader,
        PurchaseRateReader,
        SaleReader,
        PurchaseWriter,
        ...accountProviders(ACCOUNTS),
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: purchaseDateBalanceRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: dailyExchangeRateRepository },
        { provide: getRepositoryToken(UserBalance), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: getRepositoryToken(DailySecurity), useValue: dailySecurityRepository },
        { provide: SecurityRefresher, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(BalanceService);
  });

  it('USD 종목은 매수일 최신순으로 수량·매수가·매도일과 매수일(이전 최근) 환율을 돌려준다', async () => {
    securityRepository.findOneBy.mockResolvedValue({ ...AAPL, shortenedName: '애플' });
    purchaseDateBalanceRepository.find.mockResolvedValue([
      { purchaseDate: '2026-02-07', sequence: 2, accountId: 2, amount: '1.500000', price: '230.120000', saleDate: null },
      { purchaseDate: '2026-02-07', sequence: 1, accountId: 1, amount: '2.000000', price: '231.000000', saleDate: '2026-05-01' },
      { purchaseDate: '2026-01-02', sequence: 1, accountId: 2, amount: '10.000000', price: '271.010000', saleDate: null },
    ]);
    dailyExchangeRateRepository.findOne.mockImplementation(
      ({ where }: { where: { date: { value: string } } }) =>
        Promise.resolve(
          where.date.value === '2026-02-07'
            ? { date: '2026-02-06', closingRate: '1445.100000' } // 토요일 → 금요일
            : { date: '2026-01-02', closingRate: '1441.570000' },
        ),
    );

    const result = await service.getPurchases({ id: 6, rules: [] }, { securityId: AAPL.id });

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledWith({
      where: { userId: 6, securityId: AAPL.id },
      order: { purchaseDate: 'DESC', sequence: 'DESC' },
    });
    // 같은 매수일은 한 번만 조회 (매수일 2개 + 매도일 1개)
    expect(dailyExchangeRateRepository.findOne).toHaveBeenCalledTimes(3);
    expect(dailyExchangeRateRepository.findOne).toHaveBeenCalledWith({
      where: { currency: Currency.USD, date: LessThanOrEqual('2026-02-07') },
      order: { date: 'DESC' },
    });
    expect(result).toEqual({
      security: AAPL,
      // 보유 수량은 미매도분만 (매도한 1번 계좌 2주 제외)
      amount: '11.500000',
      accountAmounts: [amountOf(2, '11.500000')],
      items: [
        { purchaseDate: '2026-02-07', sequence: 2, accountId: 2, securityCompany: 'TOSS', accountType: 'NORMAL', amount: '1.500000', price: '230.12', purchaseAmount: '345.180000', basisDate: '2026-02-07', adjustedAmount: '1.500000', adjustedPrice: '230.120000', saleDate: null, exchangeRate: '1445.1', exchangeRateDate: '2026-02-06', ...UNSOLD },
        { purchaseDate: '2026-02-07', sequence: 1, accountId: 1, securityCompany: 'KIWOOM', accountType: 'NORMAL', amount: '2.000000', price: '231.00', purchaseAmount: '462.000000', basisDate: '2026-02-07', adjustedAmount: '2.000000', adjustedPrice: '231.000000', saleDate: '2026-05-01', exchangeRate: '1445.1', exchangeRateDate: '2026-02-06', ...UNSOLD, saleKind: SaleKind.TRADE, saleExchangeRate: '1441.57', saleExchangeRateDate: '2026-01-02' },
        { purchaseDate: '2026-01-02', sequence: 1, accountId: 2, securityCompany: 'TOSS', accountType: 'NORMAL', amount: '10.000000', price: '271.01', purchaseAmount: '2710.100000', basisDate: '2026-01-02', adjustedAmount: '10.000000', adjustedPrice: '271.010000', saleDate: null, exchangeRate: '1441.57', exchangeRateDate: '2026-01-02', ...UNSOLD },
      ],
    });
  });

  it('USD 매수분에 저장된 환율이 있으면 그 환율(기준일 null), 없으면 매수일 환율을 돌려준다', async () => {
    securityRepository.findOneBy.mockResolvedValue(AAPL);
    purchaseDateBalanceRepository.find.mockResolvedValue([
      { purchaseDate: '2026-02-07', sequence: 1, accountId: 1, amount: '1.000000', price: '230.000000', saleDate: null, exchangeRate: '1430.250000' },
      { purchaseDate: '2026-01-02', sequence: 1, accountId: 1, amount: '1.000000', price: '271.000000', saleDate: null, exchangeRate: null },
    ]);
    dailyExchangeRateRepository.findOne.mockResolvedValue({
      date: '2026-01-02',
      closingRate: '1441.570000',
    });

    const result = await service.getPurchases({ id: 6, rules: [] }, { securityId: AAPL.id });

    expect(dailyExchangeRateRepository.findOne).toHaveBeenCalledTimes(1);
    expect(result.items.map(({ exchangeRate, exchangeRateDate }) => ({ exchangeRate, exchangeRateDate }))).toEqual([
      { exchangeRate: '1430.25', exchangeRateDate: null },
      { exchangeRate: '1441.57', exchangeRateDate: '2026-01-02' },
    ]);
  });

  it('KRW 종목은 정수로 버리고 환율은 null (환율 조회 안 함)', async () => {
    securityRepository.findOneBy.mockResolvedValue(REIT);
    purchaseDateBalanceRepository.find.mockResolvedValue([
      { purchaseDate: '2026-01-02', sequence: 1, accountId: 3, amount: '5000.000000', price: '4900.000000', saleDate: null },
    ]);

    const result = await service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id });

    expect(dailyExchangeRateRepository.findOne).not.toHaveBeenCalled();
    expect(result.items).toEqual([
      { purchaseDate: '2026-01-02', sequence: 1, accountId: 3, securityCompany: 'MIRAE_ASSET', accountType: 'NORMAL', amount: '5000', price: '4900', purchaseAmount: '24500000', basisDate: '2026-01-02', adjustedAmount: '5000', adjustedPrice: '4900', saleDate: null, exchangeRate: null, exchangeRateDate: null, ...UNSOLD },
    ]);
  });

  it('보유 수량을 전체·계좌별(계좌 id 순)로 나누고, 매도분과 수량 0인 계좌는 뺀다', async () => {
    securityRepository.findOneBy.mockResolvedValue(REIT);
    purchaseDateBalanceRepository.find.mockResolvedValue([
      { purchaseDate: '2026-03-02', sequence: 1, accountId: 2, amount: '7.000000', price: '4900.000000', saleDate: null },
      { purchaseDate: '2026-02-02', sequence: 1, accountId: 4, amount: '4.000000', price: '4900.000000', saleDate: '2026-04-01' },
      { purchaseDate: '2026-01-02', sequence: 2, accountId: 3, amount: '3.000000', price: '4900.000000', saleDate: null },
      { purchaseDate: '2026-01-02', sequence: 1, accountId: 2, amount: '5.000000', price: '4900.000000', saleDate: null },
    ]);

    const result = await service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id });

    expect(result.amount).toBe('15');
    expect(result.accountAmounts).toEqual([amountOf(2, '12'), amountOf(3, '3')]);
    expect(result.items).toHaveLength(4);
  });

  it('accountId를 주면 그 계좌 매수분만 조회한다', async () => {
    securityRepository.findOneBy.mockResolvedValue(REIT);
    purchaseDateBalanceRepository.find.mockResolvedValue([]);

    await service.getPurchases(
      { id: 6, rules: [] },
      { securityId: REIT.id, accountId: 2 },
    );

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledWith({
      where: { userId: 6, securityId: REIT.id, accountId: 2 },
      order: { purchaseDate: 'DESC', sequence: 'DESC' },
    });
  });

  it('accountId가 없으면 전체 계좌로 조회한다', async () => {
    securityRepository.findOneBy.mockResolvedValue(REIT);
    purchaseDateBalanceRepository.find.mockResolvedValue([]);

    await service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id });

    expect(purchaseDateBalanceRepository.find).toHaveBeenCalledWith({
      where: { userId: 6, securityId: REIT.id },
      order: { purchaseDate: 'DESC', sequence: 'DESC' },
    });
  });

  it('매수 내역이 없으면 빈 목록, 종목이 없으면 404', async () => {
    securityRepository.findOneBy.mockResolvedValueOnce(REIT);
    purchaseDateBalanceRepository.find.mockResolvedValue([]);
    await expect(service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id })).resolves.toEqual({
      security: REIT,
      amount: '0',
      accountAmounts: [],
      items: [],
    });

    securityRepository.findOneBy.mockResolvedValueOnce(null);
    await expect(
      service.getPurchases({ id: 6, rules: [] }, { securityId: 'NOPE' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('매도가와 매매손익', () => {
    const itemsOf = async (rows: object[]) => {
      purchaseDateBalanceRepository.find.mockResolvedValue(
        rows.map((row, i) => ({ sequence: i + 1, accountId: 1, basisDate: null, ...row })),
      );
      return (await service.getPurchases({ id: 6, rules: [] }, { securityId: 'X' })).items;
    };

    afterEach(() => {
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('저장된 매도가·환율로 종목 통화 손익과 환차익이 든 원화 손익을 준다', async () => {
      securityRepository.findOneBy.mockResolvedValue(AAPL);

      const [item] = await itemsOf([
        { purchaseDate: '2026-01-02', saleDate: '2026-05-01', amount: '2.000000', price: '100.000000', exchangeRate: '1300.000000', salePrice: '110.000000', saleExchangeRate: '1400.000000', saleKind: 'TRADE' },
      ]);

      // 220 − 200 = 20달러, 220 × 1400 − 200 × 1300 = 48,000원
      expect(item).toMatchObject({
        saleKind: 'TRADE',
        salePrice: '110.000000',
        salePriceEstimated: false,
        saleExchangeRate: '1400',
        saleExchangeRateDate: null,
        realizedProfit: '20.000000',
        realizedKrwProfit: '48000',
        realizedReturnRate: '10.00',
      });
      expect(dailySecurityRepository.findOne).not.toHaveBeenCalled();
    });

    it('USD 매도가가 없으면 매도일(미국 거래일, 하루 당기지 않음) 이전 최근 종가로 추정한다', async () => {
      securityRepository.findOneBy.mockResolvedValue(AAPL);
      dailySecurityRepository.findOne.mockResolvedValue({ date: '2026-05-01', closingPrice: '120.000000' });
      dailyExchangeRateRepository.findOne.mockResolvedValue({ date: '2026-04-30', closingRate: '1400.000000' });

      const [item] = await itemsOf([
        { purchaseDate: '2026-01-02', saleDate: '2026-05-01', amount: '1.000000', price: '100.000000', exchangeRate: '1300.000000' },
      ]);

      expect(dailySecurityRepository.findOne).toHaveBeenCalledWith({
        where: { id: undefined, date: LessThanOrEqual('2026-05-01') },
        order: { date: 'DESC' },
      });
      expect(item).toMatchObject({
        salePrice: '120.000000',
        salePriceEstimated: true,
        saleExchangeRate: '1400',
        saleExchangeRateDate: '2026-04-30',
        realizedProfit: '20.000000',
        realizedKrwProfit: '38000',
      });
    });

    it('추정 종가 날짜와 매도일 사이에 분할이 있으면 매도가는 매도일 기준, 금액은 그대로다', async () => {
      splits[REIT.id] = [splitOf('2026-05-01')];
      securityRepository.findOneBy.mockResolvedValue(REIT);
      // 분할 전날 종가밖에 없다 (10주 × 5,000 = 100주 × 500)
      dailySecurityRepository.findOne.mockResolvedValue({ date: '2026-04-30', closingPrice: '5000.000000' });

      const [item] = await itemsOf([
        { purchaseDate: '2026-01-02', saleDate: '2026-05-01', amount: '10.000000', price: '4000.000000' },
      ]);

      expect(item).toMatchObject({ salePrice: '500', realizedProfit: '10000', realizedKrwProfit: '10000', realizedReturnRate: '25.00' });
    });

    it('출고는 매도가·손익이 null이고, 종가가 없는 매도는 손익만 모른다', async () => {
      securityRepository.findOneBy.mockResolvedValue(REIT);
      dailySecurityRepository.findOne.mockResolvedValue(null);

      const items = await itemsOf([
        { purchaseDate: '2026-01-02', saleDate: '2026-05-01', amount: '10.000000', price: '4000.000000', saleKind: 'TRANSFER_OUT' },
        { purchaseDate: '2026-01-02', saleDate: '2026-05-01', amount: '10.000000', price: '4000.000000', saleKind: 'TRADE' },
      ]);

      expect(items[0]).toMatchObject({ ...UNSOLD, saleKind: 'TRANSFER_OUT' });
      expect(items[1]).toMatchObject({ ...UNSOLD, saleKind: 'TRADE' });
    });
  });

  it('분할 뒤에 판 행은 단가를 자르지 않고, 원금은 원래 원금(10,000)을 준다', async () => {
    securityRepository.findOneBy.mockResolvedValue(REIT);
    dailySecurityRepository.findOne.mockResolvedValue(null);
    const row = { accountId: 1, saleDate: '2026-06-01', amount: '30.000000', price: '333.333333', basisDate: '2026-06-01' };
    purchaseDateBalanceRepository.find.mockResolvedValue([
      { ...row, purchaseDate: '2026-01-02', sequence: 2 },
      { ...row, purchaseDate: '2026-01-02', sequence: 1, amount: '100.000000', price: '490.000000' },
    ]);

    const { items } = await service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id });

    expect(items.map((item) => [item.price, item.purchaseAmount])).toEqual([
      ['333.333333', '10000'],
      ['490', '49000'],
    ]);
  });

  describe('분할', () => {
    afterEach(() => {
      for (const id of Object.keys(splits)) {
        delete splits[id];
      }
    });

    it('저장된 수량·단가는 그대로 두고, 보유 행은 오늘·매도 행은 매도일 기준 값을 따로 준다', async () => {
      splits[REIT.id] = [splitOf('2026-05-01'), splitOf('2099-01-01')];
      securityRepository.findOneBy.mockResolvedValue(REIT);
      const row = { sequence: 1, accountId: 1, amount: '10.000000', price: '4900.000000', basisDate: null };
      purchaseDateBalanceRepository.find.mockResolvedValue([
        // 분할 후 매수, 분할 전 매수·보유, 분할 전 매도, 분할 뒤 매도(매도일 기준으로 다시 저장된 행)
        { ...row, purchaseDate: '2026-05-01', saleDate: null },
        { ...row, purchaseDate: '2026-01-02', saleDate: null },
        { ...row, purchaseDate: '2026-01-02', sequence: 2, saleDate: '2026-04-30' },
        { ...row, purchaseDate: '2026-01-02', sequence: 3, amount: '33.333333', price: '490.000000', saleDate: '2026-06-01', basisDate: '2026-06-01' },
      ]);

      const result = await service.getPurchases({ id: 6, rules: [] }, { securityId: REIT.id });

      expect(
        result.items.map((item) => [item.amount, item.price, item.basisDate, item.adjustedAmount, item.adjustedPrice]),
      ).toEqual([
        ['10', '4900', '2026-05-01', '10', '4900'],
        ['10', '4900', '2026-01-02', '100', '490'],
        ['10', '4900', '2026-01-02', '10', '4900'],
        ['33.333333', '490', '2026-06-01', '33.333333', '490'],
      ]);
      // 보유 수량 요약도 오늘 기준: 10 + 100
      expect(result.amount).toBe('110');
      expect(result.accountAmounts).toEqual([amountOf(1, '110')]);
    });
  });
});

describe('purchaseHistorySchema', () => {
  it('securityId 앞뒤 공백을 지우고, 없거나 공백뿐이면 거절한다', () => {
    expect(purchaseHistorySchema.parse({ securityId: ' US0378331005 ' })).toEqual({
      securityId: 'US0378331005',
    });
    expect(purchaseHistorySchema.safeParse({}).success).toBe(false);
    expect(purchaseHistorySchema.safeParse({ securityId: ' ' }).success).toBe(false);
  });

  it('accountId는 선택이고 숫자로 바꾸며, 양의 정수가 아니면 거절한다', () => {
    expect(
      purchaseHistorySchema.parse({ securityId: 'US0378331005', accountId: '2' }),
    ).toEqual({ securityId: 'US0378331005', accountId: 2 });
    expect(
      purchaseHistorySchema.safeParse({ securityId: 'US0378331005', accountId: '0' })
        .success,
    ).toBe(false);
  });
});
