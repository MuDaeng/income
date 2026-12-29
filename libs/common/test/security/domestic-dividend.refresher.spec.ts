import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Currency } from '../../src/security/currency.enum.js';
import type { DividendFetcher } from '../../src/security/dividend.fetcher.js';
import { DomesticDividendRefresher } from '../../src/security/domestic-dividend.refresher.js';
import { SearchType } from '../../src/security/search-type.enum.js';
import type { SecuritySearch } from '../../src/security/security-seacrh.entity.js';
import { SecuritySearchWriter } from '../../src/security/security-search.writer.js';
import type { Security } from '../../src/security/security.entity.js';
import type { StockSplitFetcher } from '../../src/security/stock-split.fetcher.js';

const SAMSUNG = { id: 'KR7005930003', symbol: '005930', currency: Currency.KRW } as Security;
const APPLE = { id: 'US0378331005', symbol: 'AAPL', currency: Currency.USD } as Security;
const UPDATED = { status: 'UPDATED' };
const SKIPPED = { status: 'SKIPPED' };

describe('DomesticDividendRefresher.refresh', () => {
  let rows: SecuritySearch[];
  /** upsert한 행을 다음 조회가 읽는 security_search */
  const repository = {
    findBy: ({ id }: { id: string }) =>
      Promise.resolve(rows.filter((row) => row.id === id)),
    upsert: (saved: SecuritySearch[]) => {
      rows = [
        ...rows.filter((row) => !saved.some((s) => s.id === row.id && s.type === row.type)),
        ...saved,
      ];
      return Promise.resolve();
    },
  } as unknown as Repository<SecuritySearch>;
  const fetchDividends = vi.fn<DividendFetcher['fetchAndSave']>();
  const fetchSplits = vi.fn<StockSplitFetcher['fetchAndSave']>();
  const newRefresher = () =>
    new DomesticDividendRefresher(
      repository,
      { fetchAndSave: fetchDividends } as unknown as DividendFetcher,
      { fetchAndSave: fetchSplits } as unknown as StockSplitFetcher,
      new SecuritySearchWriter(repository),
    );

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T07:45:00+09:00'));
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    rows = [];
    fetchDividends.mockResolvedValue({ fetched: 1, saved: 1 });
    fetchSplits.mockResolvedValue({ fetched: 0, saved: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('api와 batch가 따로 불러도 조회 기록을 같이 써서 하루에 한 번만 받는다', async () => {
    await expect(newRefresher().refresh(SAMSUNG)).resolves.toEqual({
      [SearchType.INCOME]: UPDATED,
      [SearchType.SPLIT]: UPDATED,
    });
    await expect(newRefresher().refresh(SAMSUNG)).resolves.toEqual({
      [SearchType.INCOME]: SKIPPED,
      [SearchType.SPLIT]: SKIPPED,
    });
    expect(fetchDividends.mock.calls).toEqual([
      [SAMSUNG, '2000-01-01', '2027-12-29'],
    ]);
    expect(fetchSplits).toHaveBeenCalledTimes(1);

    // 다음 날은 마지막 조회일 − 1년부터
    vi.setSystemTime(new Date('2026-12-30T07:45:00+09:00'));
    await newRefresher().refresh(SAMSUNG);
    expect(fetchDividends).toHaveBeenLastCalledWith(SAMSUNG, '2025-12-29', '2027-12-30');
  });

  it('실패한 종류는 오류를 돌려주고 기록을 남기지 않아 같은 날 다시 시도한다', async () => {
    fetchDividends.mockRejectedValueOnce(new Error('KIS 500'));
    await expect(newRefresher().refresh(SAMSUNG)).resolves.toEqual({
      [SearchType.INCOME]: { status: 'FAILED', message: 'KIS 500' },
      [SearchType.SPLIT]: UPDATED,
    });
    await expect(newRefresher().refresh(SAMSUNG)).resolves.toEqual({
      [SearchType.INCOME]: UPDATED,
      [SearchType.SPLIT]: SKIPPED,
    });
  });

  it('KRW가 아니면 받지 않는다', async () => {
    await expect(newRefresher().refresh(APPLE)).resolves.toEqual({
      [SearchType.INCOME]: SKIPPED,
      [SearchType.SPLIT]: SKIPPED,
    });
    expect(fetchDividends).not.toHaveBeenCalled();
  });
});
