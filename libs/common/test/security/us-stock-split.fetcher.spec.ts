import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { MassiveClient } from '../../src/client/massive/massive.client.js';
import type { MassiveSplit } from '../../src/client/massive/massive.types.js';
import type { Security } from '../../src/security/security.entity.js';
import { StockSplitSource } from '../../src/security/stock-split-source.enum.js';
import type { StockSplitWriter } from '../../src/security/stock-split.writer.js';
import { UsStockSplitFetcher } from '../../src/security/us-stock-split.fetcher.js';

const split = (overrides: Partial<MassiveSplit>): MassiveSplit => ({
  id: 'E1',
  ticker: 'NVDA',
  execution_date: '2026-06-10',
  split_from: 1,
  split_to: 10,
  ...overrides,
});

describe('UsStockSplitFetcher.importFromMassive', () => {
  const find = vi.fn();
  const getSplits = vi.fn<MassiveClient['getSplits']>();
  const saveCollected = vi.fn<StockSplitWriter['saveCollected']>();
  const fetcher = new UsStockSplitFetcher(
    { find } as unknown as Repository<Security>,
    { getSplits } as unknown as MassiveClient,
    { saveCollected } as unknown as StockSplitWriter,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T05:30:00Z'));
    find.mockResolvedValue([
      { id: 'US67066G1040', symbol: 'NVDA' },
      { id: 'US0605056821', symbol: 'BAC-P' },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('최근 2년부터 전 종목 분할(예정 포함)을 받아 USD 종목만, 비율이 0보다 큰 것만 저장한다', async () => {
    getSplits.mockResolvedValue([
      split({}),
      split({ ticker: 'BACpP', execution_date: '2027-01-15', split_from: 20, split_to: 1 }),
      split({ ticker: 'NVDA', execution_date: '2025-03-03', split_from: 1, split_to: 1.05, adjustment_type: 'stock_dividend' }),
      split({ ticker: 'ZZZZ' }),
      split({ split_from: 0 }),
    ]);
    saveCollected.mockResolvedValue(3);

    await expect(fetcher.importFromMassive()).resolves.toEqual({
      from: '2024-12-28',
      fetched: 5,
      saved: 3,
    });
    expect(getSplits).toHaveBeenCalledWith('2024-12-28');
    expect(saveCollected).toHaveBeenCalledWith(
      StockSplitSource.MASSIVE,
      [
        { id: 'US67066G1040', effectiveDate: '2026-06-10', ratioFrom: '1.000000', ratioTo: '10.000000' },
        { id: 'US0605056821', effectiveDate: '2027-01-15', ratioFrom: '20.000000', ratioTo: '1.000000' },
        { id: 'US67066G1040', effectiveDate: '2025-03-03', ratioFrom: '1.000000', ratioTo: '1.050000' },
      ],
      { today: '2026-12-28' },
    );
  });

  it('원천이 0건이면 저장된 예정 분할을 지우지 않게 저장을 건너뛴다', async () => {
    getSplits.mockResolvedValue([]);
    await expect(fetcher.importFromMassive()).resolves.toMatchObject({ fetched: 0, saved: 0 });
    expect(saveCollected).not.toHaveBeenCalled();
  });
});
