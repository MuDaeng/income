import { Logger } from '@nestjs/common';
import type { FindOperator, Repository } from 'typeorm';
import type { KisClient } from '../../src/client/kis/kis.client.js';
import type { KisMarketDayItem } from '../../src/client/kis/kis.types.js';
import type { MassiveClient } from '../../src/client/massive/massive.client.js';
import { HolidayMarket } from '../../src/security/holiday-market.enum.js';
import type { MarketHoliday } from '../../src/security/market-holiday.entity.js';
import { MarketHolidayFetcher } from '../../src/security/market-holiday.fetcher.js';
import { MarketHolidayWriter } from '../../src/security/market-holiday.writer.js';

const day = (bass_dt: string, opnd_yn: 'Y' | 'N', bzdy_yn = opnd_yn) =>
  ({ bass_dt, opnd_yn, bzdy_yn, tr_day_yn: 'Y', sttl_day_yn: opnd_yn }) as KisMarketDayItem;
const us = (date: string, status = 'closed', exchange = 'NYSE') => ({
  date,
  exchange,
  name: 'Holiday',
  status,
});

describe('MarketHolidayFetcher.importAll', () => {
  let stored: { market: HolidayMarket; date: string }[];
  const repository = {
    findBy: ({ market, date }: { market: HolidayMarket; date: FindOperator<string> }) => {
      const [from, to] = date.value as unknown as [string, string];
      return Promise.resolve(
        stored.filter((row) => row.market === market && row.date >= from && row.date <= to),
      );
    },
    delete: (key: { market: HolidayMarket; date: string }) => {
      stored = stored.filter((row) => row.market !== key.market || row.date !== key.date);
      return Promise.resolve();
    },
    upsert: (rows: { market: HolidayMarket; date: string }[]) => {
      stored = [
        ...stored.filter((row) => !rows.some((r) => r.market === row.market && r.date === row.date)),
        ...rows.map(({ market, date }) => ({ market, date })),
      ];
      return Promise.resolve();
    },
  } as unknown as Repository<MarketHoliday>;
  const getMarketDays = vi.fn<KisClient['getMarketDays']>();
  const getUpcomingHolidays = vi.fn<MassiveClient['getUpcomingHolidays']>();
  const fetcher = new MarketHolidayFetcher(
    { getMarketDays } as unknown as KisClient,
    { getUpcomingHolidays } as unknown as MassiveClient,
    new MarketHolidayWriter(repository),
  );
  const dates = (market: HolidayMarket) =>
    stored.filter((row) => row.market === market).map(({ date }) => date).toSorted();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    // 미국 동부로는 12-28 17:30
    vi.setSystemTime(new Date('2026-12-29T07:30:00+09:00'));
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    stored = [];
    getMarketDays.mockResolvedValue([
      day('20261229', 'Y'),
      day('20261231', 'N', 'Y'),
      day('20270101', 'N'),
      day('20270102', 'N'),
      day('20270104', 'Y'),
    ]);
    getUpcomingHolidays.mockResolvedValue([
      us('2027-01-01'),
      us('2027-01-01', 'closed', 'NASDAQ'),
      us('2027-11-25'),
      us('2027-11-26', 'early-close'),
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('국내는 개장하지 않는 평일(연말 폐장일 포함), 미국은 휴장일만 저장하고 조기 폐장일은 빼며, 다시 받아도 같다', async () => {
    const result = {
      KR: { to: '2027-01-04', saved: 2 },
      US: { to: '2027-11-26', saved: 2 },
    };
    await expect(fetcher.importAll()).resolves.toEqual(result);
    await expect(fetcher.importAll()).resolves.toEqual(result);

    expect(getMarketDays).toHaveBeenCalledWith('20261229');
    expect(dates(HolidayMarket.KR)).toEqual(['2026-12-31', '2027-01-01']);
    expect(dates(HolidayMarket.US)).toEqual(['2027-01-01', '2027-11-25']);
  });

  it('받은 기간에서 사라진 휴장일은 지우고, 지난 휴장일과 받은 기간 뒤의 날짜는 남긴다', async () => {
    stored = ['2026-12-25', '2026-12-30', '2027-02-08'].map((date) => ({
      market: HolidayMarket.KR,
      date,
    }));
    await fetcher.importAll();
    expect(dates(HolidayMarket.KR)).toEqual([
      '2026-12-25',
      '2026-12-31',
      '2027-01-01',
      '2027-02-08',
    ]);
  });

  it('한쪽이 실패하거나 비어 있으면 저장된 값을 두고, 다른 쪽은 저장한 뒤 던진다', async () => {
    stored = [{ market: HolidayMarket.KR, date: '2026-12-31' }];
    getMarketDays.mockResolvedValueOnce([]);
    await expect(fetcher.importAll()).rejects.toThrow(
      '휴장일 수집 실패: KR 받은 날짜가 없음 (저장됨: {"US":{"to":"2027-11-26","saved":2}})',
    );
    expect(dates(HolidayMarket.KR)).toEqual(['2026-12-31']);
    expect(dates(HolidayMarket.US)).toHaveLength(2);

    getUpcomingHolidays.mockRejectedValueOnce(new Error('Massive 휴장일 조회 실패: 500'));
    await expect(fetcher.importAll()).rejects.toThrow('US Massive 휴장일 조회 실패: 500');
    expect(dates(HolidayMarket.KR)).toEqual(['2026-12-31', '2027-01-01']);
  });
});
