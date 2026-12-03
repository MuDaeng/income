import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { In, LessThanOrEqual } from 'typeorm';
import {
  Currency,
  DailyExchangeRate,
  DailySecurity,
  PurchaseDateBalance,
  Security,
  SecurityCompany,
  SecurityMarket,
  User,
  UserBalance,
} from '@app/common';
import { SecurityRefresher } from '../../../src/security/security.refresher.js';
import { accountProviders } from '../account-providers.js';
import { BalanceService } from '../../../src/balance/restapi/balance.service.js';
import { PurchaseRateReader } from '../../../src/balance/purchase-rate.reader.js';
import { PurchaseWriter } from '../../../src/balance/purchase.writer.js';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';
import { AccountWriter } from '../../../src/user/account.writer.js';
import type { KisOrderExecutionRequest } from '../../../src/balance/restapi/dto/bulk-register-balance-kis.schema.js';

// 단위 테스트에서는 트랜잭션 컨텍스트 없이 메서드만 실행
vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => undefined,
}));

const SAMSUNG = {
  id: 'KR7005930003',
  symbol: '005930',
  currency: Currency.KRW,
  market: SecurityMarket.KOSPI,
};
const APPLE = {
  id: 'US0378331005',
  symbol: 'AAPL',
  currency: Currency.USD,
  market: SecurityMarket.NASDAQ,
};
const BERKSHIRE_B = {
  id: 'US0846707026',
  symbol: 'BRK.B',
  currency: Currency.USD,
  market: SecurityMarket.NYSE,
};

const krBuy = (
  overrides: Partial<KisOrderExecutionRequest> = {},
): KisOrderExecutionRequest => ({
  market: 'DOMESTIC',
  orderDate: '2026-10-16',
  orderNo: '0000123456',
  side: 'BUY',
  symbol: '005930',
  exchange: 'KRX',
  currency: 'KRW',
  executedQuantity: '3',
  executedPrice: '70000.7',
  ...overrides,
});

const usBuy = (
  overrides: Partial<KisOrderExecutionRequest> = {},
): KisOrderExecutionRequest =>
  krBuy({
    market: 'OVERSEAS',
    symbol: 'AAPL',
    exchange: 'NASD',
    currency: 'USD',
    executedQuantity: '0.1234567',
    executedPrice: '189.1234567',
    ...overrides,
  });

const user = { id: 1, rules: [] };

describe('BalanceService.bulkRegisterKis', () => {
  const userRepository = { findOne: vi.fn() };
  const securityRepository = { findBy: vi.fn() };
  const exchangeRateRepository = { findOne: vi.fn() };
  const purchaseWriter = {
    removeByAccount: vi.fn(),
    append: vi.fn(),
    sellLifo: vi.fn(),
  };
  let service: BalanceService;
  let accountWriter: AccountWriter;

  beforeEach(async () => {
    vi.resetAllMocks();
    userRepository.findOne.mockResolvedValue({ id: 1 });
    purchaseWriter.removeByAccount.mockResolvedValue(4);
    securityRepository.findBy.mockResolvedValue([SAMSUNG, APPLE, BERKSHIRE_B]);
    exchangeRateRepository.findOne.mockResolvedValue(null);

    const moduleRef = await Test.createTestingModule({
      providers: [
        BalanceService,
        DailyPriceReader,
        ExchangeRateReader,
        PurchaseRateReader,
        { provide: PurchaseWriter, useValue: purchaseWriter },
        ...accountProviders(),
        { provide: getRepositoryToken(PurchaseDateBalance), useValue: {} },
        { provide: getRepositoryToken(UserBalance), useValue: {} },
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: getRepositoryToken(DailySecurity), useValue: {} },
        {
          provide: getRepositoryToken(DailyExchangeRate),
          useValue: exchangeRateRepository,
        },
        { provide: SecurityRefresher, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(BalanceService);
    accountWriter = moduleRef.get(AccountWriter);
  });

  it('사용자를 잠근 뒤 한국투자증권 계좌(입력이 없으면 첫 계좌)의 매수분을 모두 지운다', async () => {
    const resolve = vi.spyOn(accountWriter, 'resolve');

    const result = await service.bulkRegisterKis(user, {
      accountNo: '12345678-01',
      transactionList: [krBuy()],
    });

    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(resolve).toHaveBeenCalledWith(
      1,
      SecurityCompany.KOREA_INVESTMENT,
      undefined,
    );
    expect(purchaseWriter.removeByAccount).toHaveBeenCalledWith(1, 1);
    expect(result).toEqual({
      accountId: 1,
      deletedCount: 4,
      boughtCount: 1,
      soldCount: 0,
      skipped: [],
    });
  });

  it('accountId를 주면 그 계좌를 다시 만든다', async () => {
    const result = await service.bulkRegisterKis(user, {
      accountId: 7,
      transactionList: [krBuy()],
    });

    expect(purchaseWriter.removeByAccount).toHaveBeenCalledWith(1, 7);
    expect(result.accountId).toBe(7);
  });

  it('국내 매수는 주문일로 시세 검증 없이 정수로 버려 등록하고 환율은 null', async () => {
    await service.bulkRegisterKis(user, { transactionList: [krBuy()] });

    expect(securityRepository.findBy).toHaveBeenCalledWith({
      symbol: In(['005930']),
    });
    expect(purchaseWriter.append).toHaveBeenCalledWith({
      userId: 1,
      accountId: 1,
      securityId: SAMSUNG.id,
      purchaseDate: '2026-10-16',
      amount: '3',
      price: '70000',
      saleDate: null,
      exchangeRate: null,
    });
    expect(exchangeRateRepository.findOne).not.toHaveBeenCalled();
  });

  it('미국 매수는 소수 6자리로 버리고, 환율은 주문일(포함) 이전 최근 USD 환율을 쓴다', async () => {
    exchangeRateRepository.findOne.mockResolvedValue({
      closingRate: '1400.5000009',
    });

    await service.bulkRegisterKis(user, { transactionList: [usBuy()] });

    expect(exchangeRateRepository.findOne).toHaveBeenCalledWith({
      where: { currency: Currency.USD, date: LessThanOrEqual('2026-10-16') },
      order: { date: 'DESC' },
    });
    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({
        securityId: APPLE.id,
        purchaseDate: '2026-10-16',
        amount: '0.123456',
        price: '189.123456',
        exchangeRate: '1400.500000',
      }),
    );
  });

  it('주문일 이전 USD 환율이 없으면 환율 null로 등록한다', async () => {
    await service.bulkRegisterKis(user, { transactionList: [usBuy()] });

    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ securityId: APPLE.id, exchangeRate: null }),
    );
  });

  it("해외 클래스주는 KIS 표기 'BRK/B'를 'BRK.B'로 바꿔 찾는다", async () => {
    await service.bulkRegisterKis(user, {
      transactionList: [usBuy({ symbol: 'BRK/B', exchange: 'NYSE' })],
    });

    expect(securityRepository.findBy).toHaveBeenCalledWith({
      symbol: In(['BRK.B']),
    });
    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ securityId: BERKSHIRE_B.id }),
    );
  });

  it('같은 심볼이라도 통화가 다르면 다른 종목으로 본다', async () => {
    securityRepository.findBy.mockResolvedValue([
      { ...SAMSUNG, id: 'KR_X', symbol: 'AAPL' },
      APPLE,
    ]);

    await service.bulkRegisterKis(user, { transactionList: [usBuy()] });

    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ securityId: APPLE.id }),
    );
  });

  it('같은 심볼·통화의 미국 종목이 여럿이면 거래소로 고르고, 고를 수 없으면 건너뛴다', async () => {
    const nyse = { ...APPLE, id: 'US_NYSE', market: SecurityMarket.NYSE };
    securityRepository.findBy.mockResolvedValue([APPLE, nyse]);

    const result = await service.bulkRegisterKis(user, {
      transactionList: [
        usBuy({ exchange: 'NYSE' }),
        usBuy({ exchange: null, orderNo: '2' }),
      ],
    });

    expect(purchaseWriter.append).toHaveBeenCalledTimes(1);
    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ securityId: 'US_NYSE' }),
    );
    expect(result.skipped).toEqual([
      {
        side: 'BUY',
        symbol: 'AAPL',
        orderDate: '2026-10-16',
        orderNo: '2',
        reason: '종목을 찾을 수 없음',
      },
    ]);
  });

  it('매수를 주문일 오름차순으로 모두 등록한 뒤 매도를 주문일 오름차순으로 LIFO 매도한다', async () => {
    const calls: string[] = [];
    purchaseWriter.append.mockImplementation(({ purchaseDate }) => {
      calls.push(`BUY ${purchaseDate}`);
      return Promise.resolve({});
    });
    purchaseWriter.sellLifo.mockImplementation(
      (_u, _a, _s, _q, saleDate: string) => {
        calls.push(`SELL ${saleDate}`);
        return Promise.resolve([]);
      },
    );

    const result = await service.bulkRegisterKis(user, {
      transactionList: [
        krBuy({ side: 'SELL', orderDate: '2026-10-22' }),
        krBuy({ orderDate: '2026-10-20' }),
        krBuy({ side: 'SELL', orderDate: '2026-10-19' }),
        krBuy({ orderDate: '2026-10-16' }),
      ],
    });

    expect(calls).toEqual([
      'BUY 2026-10-16',
      'BUY 2026-10-20',
      'SELL 2026-10-19',
      'SELL 2026-10-22',
    ]);
    expect(result).toMatchObject({ boughtCount: 2, soldCount: 2 });
  });

  it('매도는 그 계좌 매수분에서 종목 통화로 버린 수량만큼 매도한다 (체결가는 없어도 된다)', async () => {
    await service.bulkRegisterKis(user, {
      transactionList: [usBuy({ side: 'SELL', executedPrice: null })],
    });

    expect(purchaseWriter.sellLifo).toHaveBeenCalledWith(
      1,
      1,
      APPLE.id,
      new Decimal('0.123456'),
      '2026-10-16',
      Currency.USD,
    );
  });

  it('보유 부족으로 매도가 실패하면 그대로 던진다(전체 롤백)', async () => {
    purchaseWriter.sellLifo.mockRejectedValue(
      new BadRequestException('매도 수량이 보유 수량보다 많습니다.'),
    );

    await expect(
      service.bulkRegisterKis(user, {
        transactionList: [krBuy({ side: 'SELL' })],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('매매 구분이 없거나, 종목을 못 찾거나, 체결 수량·단가가 없는(0 포함) 체결은 건너뛴다', async () => {
    const result = await service.bulkRegisterKis(user, {
      transactionList: [
        krBuy({ side: 'CANCEL', orderNo: '1' }),
        krBuy({ symbol: '999999', orderNo: '2' }),
        krBuy({ executedQuantity: null, orderNo: '3' }),
        krBuy({ executedQuantity: '0', orderNo: '4' }),
        krBuy({ executedPrice: '0', orderNo: '5' }),
        krBuy({ orderNo: undefined, executedPrice: null }),
      ],
    });

    expect(purchaseWriter.append).not.toHaveBeenCalled();
    expect(purchaseWriter.sellLifo).not.toHaveBeenCalled();
    expect(result.skipped.map(({ orderNo, reason }) => [orderNo, reason])).toEqual([
      ['1', '매매 구분 없음'],
      ['2', '종목을 찾을 수 없음'],
      ['3', '수량 또는 단가 없음'],
      ['4', '수량 또는 단가 없음'],
      ['5', '수량 또는 단가 없음'],
      [null, '수량 또는 단가 없음'],
    ]);
    expect(result).toMatchObject({ boughtCount: 0, soldCount: 0 });
  });
});
