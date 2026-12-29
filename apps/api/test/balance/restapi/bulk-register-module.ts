import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  DailyExchangeRate,
  DailyPriceReader,
  DailySecurity,
  ExchangeRateReader,
  MarketHoliday,
  PurchaseDateBalance,
  Security,
  TradingDayReader,
  User,
  UserBalance,
} from '@app/common';
import { BalanceService } from '../../../src/balance/restapi/balance.service.js';
import { PurchaseRateReader } from '../../../src/balance/purchase-rate.reader.js';
import { SaleReader } from '../../../src/balance/sale.reader.js';
import { PurchaseWriter } from '../../../src/balance/purchase.writer.js';
import { stockSplitProvider } from '../../security/stock-split-providers.js';
import { SecurityReader } from '../../../src/security/security.reader.js';
import { SecurityRefresher } from '../../../src/security/security.refresher.js';
import { accountProviders } from '../account-providers.js';

/** 증권사 거래내역 일괄 등록(Toss·KIS·키움) 테스트가 쓰는 저장소·PurchaseWriter mock */
export const bulkRegisterMocks = () => ({
  userRepository: { findOne: vi.fn() },
  securityRepository: { findBy: vi.fn() },
  exchangeRateRepository: { findOne: vi.fn() },
  dailySecurityRepository: { findOne: vi.fn(), find: vi.fn() },
  marketHolidayRepository: { findBy: vi.fn() },
  purchaseWriter: {
    removeByAccount: vi.fn(),
    append: vi.fn(),
    sellLifo: vi.fn(),
  },
});

export type BulkRegisterMocks = ReturnType<typeof bulkRegisterMocks>;

/**
 * 일괄 등록 테스트용 BalanceService 모듈 (진짜 Reader + mock 저장소, AccountWriter는 accountProviders).
 * vi.resetAllMocks 뒤에 부르면 기본값을 채운다: 사용자 { id: 1 }, USD 환율 없음, 저장된 국내 거래일·휴장일 없음(평일 계산).
 * 테스트별 값은 이 함수 뒤에 다시 정한다
 */
export async function createBulkRegisterModule(
  mocks: BulkRegisterMocks,
): Promise<TestingModule> {
  mocks.userRepository.findOne.mockResolvedValue({ id: 1 });
  mocks.exchangeRateRepository.findOne.mockResolvedValue(null);
  mocks.dailySecurityRepository.find.mockResolvedValue([]);
  mocks.marketHolidayRepository.findBy.mockResolvedValue([]);

  return Test.createTestingModule({
    providers: [
      stockSplitProvider(),
      BalanceService,
      SecurityReader,
      DailyPriceReader,
      TradingDayReader,
      ExchangeRateReader,
      PurchaseRateReader,
      SaleReader,
      { provide: PurchaseWriter, useValue: mocks.purchaseWriter },
      ...accountProviders(),
      { provide: getRepositoryToken(PurchaseDateBalance), useValue: {} },
      { provide: getRepositoryToken(UserBalance), useValue: {} },
      { provide: getRepositoryToken(User), useValue: mocks.userRepository },
      {
        provide: getRepositoryToken(Security),
        useValue: mocks.securityRepository,
      },
      {
        provide: getRepositoryToken(DailySecurity),
        useValue: mocks.dailySecurityRepository,
      },
      {
        provide: getRepositoryToken(MarketHoliday),
        useValue: mocks.marketHolidayRepository,
      },
      {
        provide: getRepositoryToken(DailyExchangeRate),
        useValue: mocks.exchangeRateRepository,
      },
      { provide: SecurityRefresher, useValue: {} },
    ],
  }).compile();
}
