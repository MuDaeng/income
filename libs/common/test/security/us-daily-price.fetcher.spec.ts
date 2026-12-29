import { Currency, DailySecurity, Security } from '@app/common';
import type { Repository } from 'typeorm';
import {
  type MassiveClient,
  MassiveDataNotReadyException,
} from '../../src/client/massive/massive.client.js';
import type { MassiveGroupedBar } from '../../src/client/massive/massive.types.js';
import { HolidayMarket } from '../../src/security/holiday-market.enum.js';
import type { TradingDayReader } from '../../src/security/trading-day.reader.js';
import { UsDailyPriceFetcher } from '../../src/security/us-daily-price.fetcher.js';

const bar = (T: string, c = 190.1234567): MassiveGroupedBar => ({
  T,
  o: 188.5,
  h: 191.25,
  l: 187.9999999,
  c,
  t: 0,
});

describe('UsDailyPriceFetcher.importFromMassive', () => {
  const upsert = vi.fn();
  const find = vi.fn();
  const getGroupedDailyStocks = vi.fn<(date: string) => Promise<MassiveGroupedBar[]>>();
  const findCalendar = vi.fn<TradingDayReader['findCalendar']>();
  let service: UsDailyPriceFetcher;

  beforeEach(() => {
    vi.resetAllMocks();
    find.mockResolvedValue([
      { id: 'US0378331005', symbol: 'AAPL' },
      { id: 'US0605056821', symbol: 'BAC-P' },
      { id: 'US0846707026', symbol: 'BRK.B' },
    ]);
    getGroupedDailyStocks.mockResolvedValue([]);
    service = new UsDailyPriceFetcher(
      { upsert } as unknown as Repository<DailySecurity>,
      { find } as unknown as Repository<Security>,
      { getGroupedDailyStocks } as unknown as MassiveClient,
      { findCalendar } as unknown as TradingDayReader,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('주말을 건너뛰고 거래일마다 한 번 호출해, USD 종목만 티커로 맞춰 6자리 버림으로 upsert한다', async () => {
    getGroupedDailyStocks.mockImplementation((date) =>
      Promise.resolve(
        date === '2026-11-06'
          ? [bar('AAPL'), bar('BACpP', 25), bar('BRK.B', 480), bar('ZZZZ')]
          : [],
      ),
    );

    // 2026-11-06(금) ~ 11-09(월)
    const result = await service.importFromMassive({
      from: '2026-11-06',
      to: '2026-11-09',
    });

    expect(find).toHaveBeenCalledWith({
      select: { id: true, symbol: true },
      where: { currency: Currency.USD },
    });
    expect(getGroupedDailyStocks.mock.calls.map(([date]) => date)).toEqual([
      '2026-11-06',
      '2026-11-09',
    ]);
    expect(upsert).toHaveBeenCalledTimes(1);
    const [rows, conflict] = upsert.mock.calls[0] as [Partial<DailySecurity>[], string[]];
    expect(conflict).toEqual(['id', 'date']);
    expect(rows).toEqual([
      {
        id: 'US0378331005',
        date: '2026-11-06',
        openingPrice: '188.500000',
        closingPrice: '190.123456',
        highestPrice: '191.250000',
        lowestPrice: '187.999999',
        updatedIp: null,
      },
      expect.objectContaining({ id: 'US0605056821', closingPrice: '25.000000' }),
      expect.objectContaining({ id: 'US0846707026', closingPrice: '480.000000' }),
    ]);
    expect(result).toEqual({
      from: '2026-11-06',
      to: '2026-11-09',
      fetched: 4,
      saved: 3,
      skipped: 1,
      firstDate: '2026-11-06',
      lastDate: '2026-11-06',
    });
  });

  it('아직 공개 전인 날짜를 만나면 그날부터 건너뛰고 받은 데까지 돌려준다', async () => {
    getGroupedDailyStocks.mockImplementation((date) =>
      date === '2026-11-12'
        ? Promise.reject(new MassiveDataNotReadyException('403 before end of day'))
        : Promise.resolve([bar('AAPL')]),
    );

    // 11-11(수) ~ 11-13(금): 11-12에서 멈추고 11-13은 호출하지 않음
    const result = await service.importFromMassive({
      from: '2026-11-11',
      to: '2026-11-13',
    });

    expect(getGroupedDailyStocks.mock.calls.map(([date]) => date)).toEqual([
      '2026-11-11',
      '2026-11-12',
    ]);
    expect(result).toMatchObject({ saved: 1, lastDate: '2026-11-11' });
  });

  describe('휴장일 건너뛰기 (skipHolidays)', () => {
    // 2026-11-26(목) 추수감사절
    const HOLIDAYS = new Set(['2026-11-26']);
    const askedDates = async (tradingDays: string[], skipHolidays?: boolean) => {
      findCalendar.mockResolvedValue({ tradingDays, holidays: HOLIDAYS });
      await service.importFromMassive({ from: '2026-11-25', to: '2026-11-30', skipHolidays });
      return getGroupedDailyStocks.mock.calls.map(([date]) => date);
    };

    it('그 뒤 거래일의 시세가 이미 있으면 휴장일을 다시 묻지 않는다', async () => {
      await expect(askedDates(['2026-11-25', '2026-11-27'], true)).resolves.toEqual([
        '2026-11-25',
        '2026-11-27',
        '2026-11-30',
      ]);
      expect(findCalendar).toHaveBeenCalledWith(HolidayMarket.US, '2026-11-25', '2026-11-30');
    });

    it.each([
      ['뒤 거래일의 시세가 아직 없으면', ['2026-11-25']],
      ['저장된 시세가 없으면', []],
      ['휴장일이라던 날에 시세가 있으면 (자료가 틀림)', ['2026-11-25', '2026-11-26', '2026-11-27']],
    ])('%s 휴장일도 묻는다', async (_, tradingDays) => {
      await expect(askedDates(tradingDays, true)).resolves.toContain('2026-11-26');
    });

    it('생략하면(backfill) 휴장일 자료를 읽지 않고 평일을 모두 묻는다', async () => {
      await expect(askedDates(['2026-11-25', '2026-11-27'])).resolves.toContain('2026-11-26');
      expect(findCalendar).not.toHaveBeenCalled();
    });
  });

  it('그 밖의 오류는 그대로 던진다', async () => {
    getGroupedDailyStocks.mockRejectedValue(new Error('502'));

    await expect(
      service.importFromMassive({ from: '2026-11-11', to: '2026-11-11' }),
    ).rejects.toThrow('502');
  });

  it('기간을 생략하면 오늘까지 최근 2년을 받는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-08T03:00:00Z'));

    const result = await service.importFromMassive({});

    const dates = getGroupedDailyStocks.mock.calls.map(([date]) => date);
    expect(dates[0]).toBe('2024-11-08');
    expect(dates.at(-1)).toBe('2026-11-06'); // 11-07·08은 주말
    expect(upsert).not.toHaveBeenCalled();
    expect(result).toMatchObject({ from: '2024-11-08', to: '2026-11-08', saved: 0 });
  });
});
