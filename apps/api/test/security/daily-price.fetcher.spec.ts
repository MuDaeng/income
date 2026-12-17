import {
  Currency,
  type DailySecurity,
  type KisClient,
  type KisDailyPriceItem,
  type Security,
  SecurityMarket,
  SecurityType,
} from '@app/common';
import type { Repository } from 'typeorm';
import { DailyPriceFetcher } from '../../src/security/daily-price.fetcher.js';

const SAMSUNG = {
  id: 'KR7005930003',
  symbol: '005930',
  type: SecurityType.STOCK,
  currency: Currency.KRW,
} as Security;
const APPLE_FIELDS = {
  id: 'US0378331005',
  symbol: 'AAPL',
  type: SecurityType.FOREIGN_STOCK,
  currency: Currency.USD,
  market: SecurityMarket.NASDAQ,
};
const APPLE = APPLE_FIELDS as Security;
const BRK_B = {
  id: 'US0846707026',
  symbol: 'BRK.B',
  type: SecurityType.FOREIGN_STOCK,
  currency: Currency.USD,
  market: SecurityMarket.NYSE,
} as Security;

const bar = (stck_bsop_date: string): KisDailyPriceItem => ({
  stck_bsop_date,
  stck_oprc: '71000',
  stck_hgpr: '72500',
  stck_lwpr: '',
  stck_clpr: '72000.5',
});

describe('DailyPriceFetcher.fetchAndSave', () => {
  const upsert = vi.fn();
  const getDailyPrices = vi.fn<KisClient['getDailyPrices']>();
  const getOverseasDailyPrices = vi.fn<KisClient['getOverseasDailyPrices']>();
  let fetcher: DailyPriceFetcher;

  beforeEach(() => {
    vi.resetAllMocks();
    fetcher = new DailyPriceFetcher(
      { upsert } as unknown as Repository<DailySecurity>,
      { getDailyPrices, getOverseasDailyPrices } as unknown as KisClient,
    );
  });

  it('KIS에서 그날 하루 시세를 단축코드로 받아 원화 정수로 upsert한다', async () => {
    getDailyPrices.mockResolvedValue([bar('20261116')]);

    await expect(fetcher.fetchAndSave(SAMSUNG, '2026-11-16')).resolves.toBe(1);

    expect(getDailyPrices).toHaveBeenCalledWith('005930', '20261116', '20261116');
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          id: SAMSUNG.id,
          date: '2026-11-16',
          openingPrice: '71000',
          closingPrice: '72000',
          highestPrice: '72500',
          lowestPrice: '0',
          updatedIp: null,
        },
      ],
      ['id', 'date'],
    );
  });

  it('시세가 없는 날(휴장일)이면 저장하지 않고 0', async () => {
    getDailyPrices.mockResolvedValue([]);

    await expect(fetcher.fetchAndSave(SAMSUNG, '2026-11-15')).resolves.toBe(0);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('요청한 날짜가 아닌 행은 버린다', async () => {
    getDailyPrices.mockResolvedValue([bar('20261113')]);

    await expect(fetcher.fetchAndSave(SAMSUNG, '2026-11-16')).resolves.toBe(0);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('USD는 KIS 해외 시세를 market의 거래소 코드로 받아 그날 행만 6자리 버림으로 upsert한다', async () => {
    getOverseasDailyPrices.mockResolvedValue([
      { xymd: '20261127', clos: '358.5400001', open: '358.21', high: '359.5', low: '355.64' },
      { xymd: '20261125', clos: '355.58', open: '353.475', high: '356.75', low: '345.13' },
    ]);

    await expect(fetcher.fetchAndSave(APPLE, '2026-11-27')).resolves.toBe(1);

    expect(getOverseasDailyPrices).toHaveBeenCalledWith('NAS', 'AAPL', '20261127');
    expect(getDailyPrices).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          id: APPLE.id,
          date: '2026-11-27',
          openingPrice: '358.210000',
          closingPrice: '358.540000',
          highestPrice: '359.500000',
          lowestPrice: '355.640000',
          updatedIp: null,
        },
      ],
      ['id', 'date'],
    );
  });

  it('USD 클래스주는 점을 슬래시로 바꿔(BRK.B → BRK/B) NYSE(NYS)로 조회한다', async () => {
    getOverseasDailyPrices.mockResolvedValue([]);

    await expect(fetcher.fetchAndSave(BRK_B, '2026-11-26')).resolves.toBe(0);
    expect(getOverseasDailyPrices).toHaveBeenCalledWith('NYS', 'BRK/B', '20261126');
    expect(upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['market 없음(컬럼 추가 전 행)', { ...APPLE_FIELDS, market: null }],
    ['미국 기타 시장', { ...APPLE_FIELDS, market: SecurityMarket.US_ETC }],
    ['KRW·USD 외 통화', { ...APPLE_FIELDS, currency: 'JPY' }],
  ])('%s이면 호출하지 않고 0', async (_, security) => {
    await expect(fetcher.fetchAndSave(security as Security, '2026-11-27')).resolves.toBe(0);
    expect(getOverseasDailyPrices).not.toHaveBeenCalled();
    expect(getDailyPrices).not.toHaveBeenCalled();
  });
});
