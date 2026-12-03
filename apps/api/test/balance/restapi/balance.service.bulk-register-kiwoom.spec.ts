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
import type { KiwoomTransactionRequest } from '../../../src/balance/restapi/dto/bulk-register-balance-kiwoom.schema.js';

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
const BAC = {
  id: 'US0605051046',
  symbol: 'BAC',
  currency: Currency.USD,
  market: SecurityMarket.NYSE,
};

/** 국내 매매: tradeDate = 결제일, executionDate = 체결일 */
const krBuy = (
  overrides: Partial<KiwoomTransactionRequest> = {},
): KiwoomTransactionRequest => ({
  market: 'DOMESTIC',
  tradeDate: '2026-10-20',
  executionDate: '2026-10-16',
  tradeNo: '000000001',
  side: 'BUY',
  symbol: '005930',
  isinCode: SAMSUNG.id,
  quantity: '3',
  price: '70000.7',
  ...overrides,
});

/** 미국 매매: executionDate 없음 */
const usBuy = (
  overrides: Partial<KiwoomTransactionRequest> = {},
): KiwoomTransactionRequest =>
  krBuy({
    market: 'US',
    tradeDate: '2026-10-16',
    executionDate: null,
    symbol: 'BAC',
    isinCode: BAC.id,
    quantity: '0.1234567',
    price: '54.1234567',
    ...overrides,
  });

const user = { id: 1, rules: [] };

describe('BalanceService.bulkRegisterKiwoom', () => {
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
    securityRepository.findBy.mockResolvedValue([SAMSUNG, BAC]);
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

  it('사용자를 잠근 뒤 키움증권 계좌(입력이 없으면 첫 계좌)의 매수분을 모두 지운다', async () => {
    const resolve = vi.spyOn(accountWriter, 'resolve');

    const result = await service.bulkRegisterKiwoom(user, {
      accountNo: '0123456789',
      transactionList: [krBuy()],
    });

    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(resolve).toHaveBeenCalledWith(1, SecurityCompany.KIWOOM, undefined);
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
    const result = await service.bulkRegisterKiwoom(user, {
      accountId: 7,
      transactionList: [krBuy()],
    });

    expect(purchaseWriter.removeByAccount).toHaveBeenCalledWith(1, 7);
    expect(result.accountId).toBe(7);
  });

  it('국내 매수는 ISIN으로 종목을 찾아 체결일(결제일 아님)로 정수로 버려 등록하고 환율은 null', async () => {
    await service.bulkRegisterKiwoom(user, { transactionList: [krBuy()] });

    expect(securityRepository.findBy).toHaveBeenCalledWith({
      id: In([SAMSUNG.id]),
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

  it('체결일이 없으면 tradeDate를 쓴다', async () => {
    await service.bulkRegisterKiwoom(user, {
      transactionList: [krBuy({ executionDate: undefined })],
    });

    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ purchaseDate: '2026-10-20' }),
    );
  });

  it('미국 매수는 tradeDate로 소수 6자리로 버리고, 환율은 거래일(포함) 이전 최근 USD 환율을 쓴다', async () => {
    exchangeRateRepository.findOne.mockResolvedValue({
      closingRate: '1400.5000009',
    });

    await service.bulkRegisterKiwoom(user, { transactionList: [usBuy()] });

    expect(exchangeRateRepository.findOne).toHaveBeenCalledWith({
      where: { currency: Currency.USD, date: LessThanOrEqual('2026-10-16') },
      order: { date: 'DESC' },
    });
    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({
        securityId: BAC.id,
        purchaseDate: '2026-10-16',
        amount: '0.123456',
        price: '54.123456',
        exchangeRate: '1400.500000',
      }),
    );
  });

  it('거래일 이전 USD 환율이 없으면 환율 null로 등록한다', async () => {
    await service.bulkRegisterKiwoom(user, { transactionList: [usBuy()] });

    expect(purchaseWriter.append).toHaveBeenCalledWith(
      expect.objectContaining({ securityId: BAC.id, exchangeRate: null }),
    );
  });

  it('매수를 거래일 오름차순으로 모두 등록한 뒤 매도를 거래일 오름차순으로 LIFO 매도한다', async () => {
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

    const result = await service.bulkRegisterKiwoom(user, {
      transactionList: [
        krBuy({ side: 'SELL', executionDate: '2026-10-22' }),
        krBuy({ executionDate: '2026-10-20' }),
        krBuy({ side: 'SELL', executionDate: '2026-10-19' }),
        krBuy({ executionDate: '2026-10-16' }),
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

  it('매도는 그 계좌 매수분에서 종목 통화로 버린 수량만큼 매도한다 (단가는 없어도 된다)', async () => {
    await service.bulkRegisterKiwoom(user, {
      transactionList: [usBuy({ side: 'SELL', price: null })],
    });

    expect(purchaseWriter.sellLifo).toHaveBeenCalledWith(
      1,
      1,
      BAC.id,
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
      service.bulkRegisterKiwoom(user, {
        transactionList: [krBuy({ side: 'SELL' })],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('매매 구분이 없거나, 종목(ISIN)을 못 찾거나, 수량·단가가 없는(0 포함) 거래는 건너뛴다', async () => {
    const result = await service.bulkRegisterKiwoom(user, {
      transactionList: [
        krBuy({ side: '입고', tradeNo: '1' }),
        krBuy({ side: null, tradeNo: '2' }),
        krBuy({ isinCode: 'KR0000000000', tradeNo: '3' }),
        krBuy({ isinCode: null, tradeNo: '4' }),
        krBuy({ quantity: null, tradeNo: '5' }),
        krBuy({ quantity: '0', tradeNo: '6' }),
        krBuy({ price: '0', tradeNo: '7' }),
        krBuy({ tradeNo: undefined, price: null }),
      ],
    });

    expect(purchaseWriter.append).not.toHaveBeenCalled();
    expect(purchaseWriter.sellLifo).not.toHaveBeenCalled();
    expect(result.skipped.map(({ tradeNo, reason }) => [tradeNo, reason])).toEqual([
      ['1', '매매 구분 없음'],
      ['2', '매매 구분 없음'],
      ['3', '종목을 찾을 수 없음'],
      ['4', '종목을 찾을 수 없음'],
      ['5', '수량 또는 단가 없음'],
      ['6', '수량 또는 단가 없음'],
      ['7', '수량 또는 단가 없음'],
      [null, '수량 또는 단가 없음'],
    ]);
    expect(result.skipped[0]).toEqual({
      side: '입고',
      symbol: '005930',
      isinCode: SAMSUNG.id,
      tradeDate: '2026-10-16',
      tradeNo: '1',
      reason: '매매 구분 없음',
    });
  });

  it('ISIN이 하나도 없으면 종목을 조회하지 않는다', async () => {
    await service.bulkRegisterKiwoom(user, {
      transactionList: [krBuy({ isinCode: null })],
    });

    expect(securityRepository.findBy).not.toHaveBeenCalled();
  });
});
