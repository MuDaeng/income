import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Currency,
  DailyExchangeRate,
  DailySecurity,
  PurchaseDateBalance,
  SaleKind,
  Security,
  User,
  UserBalance,
} from '@app/common';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { SecurityRefresher } from '../../../src/security/security.refresher.js';
import { stockSplitProvider } from '../../security/stock-split-providers.js';
import { accountProviders } from '../account-providers.js';
import { BalanceService } from '../../../src/balance/restapi/balance.service.js';
import { PurchaseRateReader } from '../../../src/balance/purchase-rate.reader.js';
import { SaleReader } from '../../../src/balance/sale.reader.js';
import { PurchaseWriter } from '../../../src/balance/purchase.writer.js';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import { ExchangeRateReader } from '../../../src/security/exchange-rate.reader.js';

// 단위 테스트에서는 트랜잭션 컨텍스트 없이 메서드만 실행
vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => undefined,
}));

const KEY = { securityId: 'US0378331005', purchaseDate: '2026-11-05', sequence: 2 };
const ROW = {
  userId: 1,
  ...KEY,
  amount: '1.000000',
  price: '230.000000',
  saleDate: '2026-11-08',
  exchangeRate: null,
  salePrice: '240.000000',
  saleExchangeRate: '1400.000000',
  saleKind: SaleKind.TRADE,
};

describe('BalanceService.updateSale', () => {
  const purchaseDateBalanceRepository = { findOneBy: vi.fn(), save: vi.fn() };
  const userRepository = { findOne: vi.fn() };
  const securityRepository = { findOneBy: vi.fn() };
  let service: BalanceService;

  beforeEach(async () => {
    vi.resetAllMocks();
    userRepository.findOne.mockResolvedValue({ id: 1 });
    purchaseDateBalanceRepository.findOneBy.mockResolvedValue({ ...ROW });
    purchaseDateBalanceRepository.save.mockImplementation((row: object) =>
      Promise.resolve(row),
    );
    securityRepository.findOneBy.mockResolvedValue({
      id: KEY.securityId,
      currency: Currency.USD,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        stockSplitProvider(),
        SecurityReader,
        BalanceService,
        DailyPriceReader,
        ExchangeRateReader,
        PurchaseRateReader,
        SaleReader,
        PurchaseWriter,
        ...accountProviders(),
        {
          provide: getRepositoryToken(PurchaseDateBalance),
          useValue: purchaseDateBalanceRepository,
        },
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: getRepositoryToken(Security), useValue: securityRepository },
        { provide: SecurityRefresher, useValue: {} },
        { provide: getRepositoryToken(UserBalance), useValue: {} },
        { provide: getRepositoryToken(DailySecurity), useValue: {} },
        { provide: getRepositoryToken(DailyExchangeRate), useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(BalanceService);
  });

  const update = (input: { salePrice: string | null; saleExchangeRate?: string | null }) =>
    service.updateSale({ id: 1, rules: [] }, { ...KEY, ...input });

  it('User 행을 잠근 뒤 매도가·환율을 버림해 저장한다', async () => {
    expect(await update({ salePrice: '250.1234567', saleExchangeRate: '1410.1234567' })).toEqual({
      ...ROW,
      salePrice: '250.123456',
      saleExchangeRate: '1410.123456',
    });
    expect(userRepository.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(purchaseDateBalanceRepository.findOneBy).toHaveBeenCalledWith({ userId: 1, ...KEY });
  });

  it('saleExchangeRate를 생략하면 그대로 두고, null이면 지운다. salePrice null은 다시 추정', async () => {
    expect(await update({ salePrice: null })).toMatchObject({ salePrice: null, saleExchangeRate: '1400.000000' });
    expect(await update({ salePrice: '250', saleExchangeRate: null })).toMatchObject({ saleExchangeRate: null });
  });

  it('KRW 종목은 환율을 무시한다', async () => {
    securityRepository.findOneBy.mockResolvedValue({ id: KEY.securityId, currency: Currency.KRW });
    purchaseDateBalanceRepository.findOneBy.mockResolvedValue({ ...ROW, saleExchangeRate: null });

    expect(await update({ salePrice: '70000.5', saleExchangeRate: '1400' })).toMatchObject({
      salePrice: '70000',
      saleExchangeRate: null,
    });
  });

  it.each([
    ['행이 없으면 404', null, NotFoundException],
    ['미매도 행이면 400', { ...ROW, saleDate: null }, BadRequestException],
    ['출고 행이면 400', { ...ROW, saleKind: SaleKind.TRANSFER_OUT }, BadRequestException],
  ])('%s, 저장하지 않는다', async (_, row, error) => {
    purchaseDateBalanceRepository.findOneBy.mockResolvedValue(row);

    await expect(update({ salePrice: '1' })).rejects.toBeInstanceOf(error);
    expect(purchaseDateBalanceRepository.save).not.toHaveBeenCalled();
  });
});
