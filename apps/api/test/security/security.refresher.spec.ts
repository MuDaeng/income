import { Logger } from '@nestjs/common';
import {
  Currency,
  type DailyPriceReader,
  type DailySecurity,
  type DividendFetcher,
  DomesticDividendRefresher,
  SearchType,
  type Security,
  type SecuritySearch,
  SecuritySearchWriter,
  type StockSplitFetcher,
} from '@app/common';
import type { Repository } from 'typeorm';
import { krwPriceDate } from '../../src/security/price-date.js';
import type { DailyPriceFetcher } from '../../src/security/daily-price.fetcher.js';
import { SecurityRefresher } from '../../src/security/security.refresher.js';

const SAMSUNG = {
  id: 'KR7005930003',
  symbol: '005930',
  currency: Currency.KRW,
} as Security;
const SK_HYNIX = {
  id: 'KR7000660001',
  symbol: '000660',
  currency: Currency.KRW,
} as Security;
const APPLE = {
  id: 'US0378331005',
  symbol: 'AAPL',
  currency: Currency.USD,
} as Security;

/** 한국 시간 오늘 */
const TODAY = '2026-11-09';
/** 15:30 전이라 채울 시세 날짜는 어제 */
const YESTERDAY = '2026-11-08';
const KRW_DIVIDEND_START = '2000-01-01';
const income = (
  lastSearchDate: string,
  fromDate: string | null = KRW_DIVIDEND_START,
) => ({ id: SAMSUNG.id, type: SearchType.INCOME, lastSearchDate, fromDate });
const price = (lastSearchDate: string) => ({
  id: SAMSUNG.id,
  type: SearchType.PRICE,
  lastSearchDate,
  fromDate: null,
});
const savedIncome = (security: Security, fromDate = KRW_DIVIDEND_START) => [
  [{ id: security.id, type: SearchType.INCOME, lastSearchDate: TODAY, fromDate, updatedIp: null }],
  ['id', 'type'],
];
/** 분할은 오늘 이미 조회한 기록 */
const split = (lastSearchDate = TODAY, fromDate = KRW_DIVIDEND_START) => ({
  id: SAMSUNG.id,
  type: SearchType.SPLIT,
  lastSearchDate,
  fromDate,
});
const savedSplit = [
  [{ id: SAMSUNG.id, type: SearchType.SPLIT, lastSearchDate: TODAY, fromDate: KRW_DIVIDEND_START, updatedIp: null }],
  ['id', 'type'],
];
const savedPrice = (lastSearchDate = YESTERDAY) => [
  [{ id: SAMSUNG.id, type: SearchType.PRICE, lastSearchDate, updatedIp: null }],
  ['id', 'type'],
];

describe('SecurityRefresher.refresh', () => {
  const findBy = vi.fn();
  const searchUpsert = vi.fn();
  const fetchDividends = vi.fn<DividendFetcher['fetchAndSave']>();
  const fetchSplits = vi.fn<StockSplitFetcher['fetchAndSave']>();
  const fetchPrices = vi.fn<DailyPriceFetcher['fetchAndSave']>();
  const findOn = vi.fn<DailyPriceReader['findOn']>();
  let errorLog: ReturnType<typeof vi.spyOn>;
  let service: SecurityRefresher;

  beforeEach(() => {
    vi.resetAllMocks();
    // 2026-11-09 00:30 KST (UTC로는 11-08)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-08T15:30:00Z'));
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    findBy.mockResolvedValue([]);
    findOn.mockResolvedValue(null);
    fetchDividends.mockResolvedValue({ fetched: 2, saved: 2 });
    fetchSplits.mockResolvedValue({ fetched: 1, saved: 1 });
    fetchPrices.mockResolvedValue(1);
    const repository = {
      findBy,
      upsert: searchUpsert,
    } as unknown as Repository<SecuritySearch>;
    const securitySearchWriter = new SecuritySearchWriter(repository);
    service = new SecurityRefresher(
      repository,
      new DomesticDividendRefresher(
        repository,
        { fetchAndSave: fetchDividends } as unknown as DividendFetcher,
        { fetchAndSave: fetchSplits } as unknown as StockSplitFetcher,
        securitySearchWriter,
      ),
      { fetchAndSave: fetchPrices } as unknown as DailyPriceFetcher,
      { findOn } as unknown as DailyPriceReader,
      securitySearchWriter,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('배당은 오늘, 시세는 채울 날짜로 이미 조회했으면 원천을 호출하지 않는다', async () => {
    findBy.mockResolvedValue([split(), income(TODAY), price(YESTERDAY)]);

    await service.refresh(SAMSUNG);

    expect(findBy).toHaveBeenCalledWith({ id: SAMSUNG.id });
    expect(fetchDividends).not.toHaveBeenCalled();
    expect(findOn).not.toHaveBeenCalled();
    expect(fetchPrices).not.toHaveBeenCalled();
    expect(searchUpsert).not.toHaveBeenCalled();
  });

  it('조회 기록이 없으면 KRW는 배당(2000-01-01~1년 뒤)과, 15:30 전이라 어제 시세(없으면 KIS)를 받고 종류마다 기록을 남긴다', async () => {
    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledWith(
      SAMSUNG,
      '2000-01-01',
      '2027-11-09',
    );
    expect(findOn).toHaveBeenCalledWith(SAMSUNG.id, YESTERDAY);
    expect(fetchPrices).toHaveBeenCalledWith(SAMSUNG, YESTERDAY);
    expect(searchUpsert.mock.calls).toEqual([
      savedIncome(SAMSUNG),
      savedSplit,
      savedPrice(),
    ]);
  });

  it('같은 종목을 동시에 갱신하면 원천은 한 번만 부르고 모두 그 갱신을 기다린다', async () => {
    let finish!: (value: { fetched: number; saved: number }) => void;
    fetchDividends.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );

    const calls = [
      service.refresh(SAMSUNG),
      service.refresh(SAMSUNG),
      service.refresh(SAMSUNG),
    ];
    await vi.waitFor(() => expect(fetchDividends).toHaveBeenCalled());
    finish({ fetched: 2, saved: 2 });
    await Promise.all(calls);

    expect(findBy).toHaveBeenCalledTimes(1);
    expect(fetchDividends).toHaveBeenCalledTimes(1);
    expect(fetchPrices).toHaveBeenCalledTimes(1);
  });

  it('다른 종목은 동시에 따로 갱신하고, 끝난 뒤의 호출은 다시 조회 기록을 확인한다', async () => {
    await Promise.all([service.refresh(SAMSUNG), service.refresh(SK_HYNIX)]);
    expect(fetchDividends).toHaveBeenCalledTimes(2);

    await service.refresh(SAMSUNG);
    expect(findBy).toHaveBeenCalledTimes(3);
  });

  it('갱신 중 예외가 나도 진행 중 기록을 지워 다음 호출은 다시 시도한다', async () => {
    findBy.mockRejectedValueOnce(new Error('DB down'));

    await expect(service.refresh(SAMSUNG)).rejects.toThrow('DB down');
    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledTimes(1);
  });

  it('15:30이 지나면 오늘 시세를 채우고 조회일도 오늘로 남긴다', async () => {
    vi.setSystemTime(new Date('2026-11-09T06:30:00Z')); // 한국 15:30
    findBy.mockResolvedValue([split(), income(TODAY), price(YESTERDAY)]);

    await service.refresh(SAMSUNG);

    expect(findOn).toHaveBeenCalledWith(SAMSUNG.id, TODAY);
    expect(fetchPrices).toHaveBeenCalledWith(SAMSUNG, TODAY);
    expect(searchUpsert.mock.calls).toEqual([savedPrice(TODAY)]);
  });

  it('채울 날짜 시세가 이미 있으면(배치가 받음) KIS를 부르지 않고 조회일만 남긴다', async () => {
    findBy.mockResolvedValue([split(), income(TODAY)]);
    findOn.mockResolvedValue({ id: SAMSUNG.id, date: YESTERDAY } as DailySecurity);

    await service.refresh(SAMSUNG);

    expect(fetchPrices).not.toHaveBeenCalled();
    expect(searchUpsert.mock.calls).toEqual([savedPrice()]);
  });

  it('KIS에 그날 시세가 없어도(휴장일) 조회일을 남겨 그날은 다시 부르지 않는다', async () => {
    findBy.mockResolvedValue([split(), income(TODAY), price('2026-11-07')]);
    fetchPrices.mockResolvedValue(0);

    await service.refresh(SAMSUNG);

    expect(fetchPrices).toHaveBeenCalledWith(SAMSUNG, YESTERDAY);
    expect(searchUpsert.mock.calls).toEqual([savedPrice()]);
  });

  it('시세만 채울 날짜로 조회했으면 배당만 받는다', async () => {
    findBy.mockResolvedValue([split(), price(YESTERDAY)]);

    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledTimes(1);
    expect(fetchPrices).not.toHaveBeenCalled();
    expect(searchUpsert.mock.calls).toEqual([savedIncome(SAMSUNG)]);
  });

  it('배당이 실패해도 시세는 받아 시세 조회일만 남기고, 예외 없이 로그를 남긴다', async () => {
    fetchDividends.mockRejectedValue(new Error('KIS 배당 조회 실패: 500'));

    await expect(service.refresh(SAMSUNG)).resolves.toBeUndefined();

    expect(fetchPrices).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith(
      expect.stringContaining('KIS 배당 조회 실패: 500'),
    );
    expect(searchUpsert.mock.calls).toEqual([savedSplit, savedPrice()]);
  });

  it('시세가 실패하면 배당 조회일만 남긴다', async () => {
    fetchPrices.mockRejectedValue(new Error('KIS 일별 시세 조회 실패'));

    await expect(service.refresh(SAMSUNG)).resolves.toBeUndefined();

    expect(errorLog).toHaveBeenCalledWith(
      expect.stringContaining('price 갱신 실패'),
    );
    expect(searchUpsert.mock.calls).toEqual([savedIncome(SAMSUNG), savedSplit]);
  });

  it('USD 종목은 배당은 batch가 받으므로 건너뛰고, 마지막으로 끝난 미국 거래일 시세만 없으면 KIS로 받는다', async () => {
    // 2026-11-09 00:30 KST = 미국 동부 11-08(일) 10:30 → 16:30 전이라 그쪽 어제 11-07
    await service.refresh(APPLE);

    expect(fetchDividends).not.toHaveBeenCalled();
    expect(findOn).toHaveBeenCalledWith(APPLE.id, '2026-11-07');
    expect(fetchPrices).toHaveBeenCalledWith(APPLE, '2026-11-07');
    expect(searchUpsert.mock.calls).toEqual([
      [[{ id: APPLE.id, type: SearchType.PRICE, lastSearchDate: '2026-11-07', updatedIp: null }], ['id', 'type']],
    ]);
  });

  it('USD 시세를 그 날짜로 이미 조회했으면(예전 USD 배당 조회 기록은 무시) 아무것도 부르지 않는다', async () => {
    findBy.mockResolvedValue([
      { id: APPLE.id, type: SearchType.INCOME, lastSearchDate: '2026-11-01', fromDate: '2024-11-01' },
      { id: APPLE.id, type: SearchType.PRICE, lastSearchDate: '2026-11-07', fromDate: null },
    ]);

    await service.refresh(APPLE);

    expect(fetchDividends).not.toHaveBeenCalled();
    expect(findOn).not.toHaveBeenCalled();
    expect(fetchPrices).not.toHaveBeenCalled();
    expect(searchUpsert).not.toHaveBeenCalled();
  });

  it('받아 둔 배당 구간이 시작일을 덮으면 마지막 조회일−1년부터만 받고 시작일은 유지한다', async () => {
    findBy.mockResolvedValue([split(), income('2026-11-01'), price(YESTERDAY)]);

    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledWith(
      SAMSUNG,
      '2025-11-01',
      '2027-11-09',
    );
    expect(searchUpsert.mock.calls).toEqual([savedIncome(SAMSUNG)]);
  });

  it('배당 시작일이 없으면(컬럼 추가 전 행) 전체 구간을 다시 받는다', async () => {
    findBy.mockResolvedValue([split(), income('2026-11-08', null), price(YESTERDAY)]);

    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledWith(
      SAMSUNG,
      '2000-01-01',
      '2027-11-09',
    );
  });

  it('2020년부터 받아 둔 국내 배당은 2000년부터 한 번 다시 받는다', async () => {
    findBy.mockResolvedValue([
      split(),
      income('2026-11-08', '2020-01-01'),
      price(YESTERDAY),
    ]);

    await service.refresh(SAMSUNG);

    expect(fetchDividends).toHaveBeenCalledWith(
      SAMSUNG,
      '2000-01-01',
      '2027-11-09',
    );
    expect(searchUpsert.mock.calls).toEqual([savedIncome(SAMSUNG)]);
  });

  it('분할 기록이 없으면 KRW는 2000-01-01부터, 있으면 마지막 조회일−1년부터 1년 뒤까지 받는다', async () => {
    findBy.mockResolvedValue([income(TODAY), price(YESTERDAY)]);
    await service.refresh(SAMSUNG);
    findBy.mockResolvedValue([income(TODAY), split('2026-11-01'), price(YESTERDAY)]);
    await service.refresh(SAMSUNG);

    expect(fetchSplits.mock.calls).toEqual([
      [SAMSUNG, '2000-01-01', '2027-11-09'],
      [SAMSUNG, '2025-11-01', '2027-11-09'],
    ]);
    expect(searchUpsert.mock.calls).toEqual([savedSplit, savedSplit]);
    expect(fetchDividends).not.toHaveBeenCalled();
  });

  it('분할이 실패해도 배당·시세는 받고, 분할 조회일은 남기지 않아 다음에 다시 시도한다', async () => {
    fetchSplits.mockRejectedValue(new Error('KIS 액면분할 조회 실패'));

    await expect(service.refresh(SAMSUNG)).resolves.toBeUndefined();

    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('split 갱신 실패'));
    expect(searchUpsert.mock.calls).toEqual([savedIncome(SAMSUNG), savedPrice()]);
  });

  it('USD 종목의 분할은 batch가 받으므로 부르지 않는다', async () => {
    await service.refresh(APPLE);
    expect(fetchSplits).not.toHaveBeenCalled();
  });

  it('KRW·USD 외 통화는 아무것도 하지 않는다', async () => {
    await service.refresh({
      id: 'JP3633400001',
      symbol: '7203',
      currency: 'JPY',
    } as unknown as Security);

    expect(findBy).not.toHaveBeenCalled();
    expect(fetchDividends).not.toHaveBeenCalled();
  });
});

describe('krwPriceDate', () => {
  it.each([
    ['15:29 KST는 어제', '2026-11-17T06:29:00Z', '2026-11-16'],
    ['15:30 KST는 오늘', '2026-11-17T06:30:00Z', '2026-11-17'],
    ['00:05 KST는 어제', '2026-11-16T15:05:00Z', '2026-11-16'],
    ['23:59 KST는 오늘', '2026-11-17T14:59:00Z', '2026-11-17'],
  ])('%s', (_, now, expected) => {
    expect(krwPriceDate(new Date(now))).toBe(expected);
  });
});
