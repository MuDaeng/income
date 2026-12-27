import { Logger } from '@nestjs/common';
import { MoreThanOrEqual, type Repository } from 'typeorm';
import { StockSplitSource } from '../../src/security/stock-split-source.enum.js';
import type { StockSplit } from '../../src/security/stock-split.entity.js';
import { StockSplitWriter } from '../../src/security/stock-split.writer.js';

const row = (id: string, effectiveDate: string, ratioTo = '10.000000') => ({
  id,
  effectiveDate,
  ratioFrom: '1.000000',
  ratioTo,
});

describe('StockSplitWriter.saveCollected', () => {
  const find = vi.fn();
  const upsert = vi.fn();
  const remove = vi.fn();
  const writer = new StockSplitWriter({
    find,
    upsert,
    delete: remove,
  } as unknown as Repository<StockSplit>);
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    // 1) MANUAL 행 2) 예정된 같은 source 행
    find.mockResolvedValue([]);
  });

  it('MANUAL 날짜는 건너뛰고, 같은 종목·날짜는 하나만 저장한다 (비율이 다르면 경고)', async () => {
    find.mockResolvedValueOnce([{ id: 'A', effectiveDate: '2025-01-02' }]);

    await expect(
      writer.saveCollected(
        StockSplitSource.MASSIVE,
        [
          row('A', '2025-01-02'),
          row('A', '2026-01-02'),
          row('A', '2026-01-02'),
          row('B', '2025-01-02', '2.000000'),
          row('B', '2025-01-02', '3.000000'),
        ],
        { today: '2026-12-28' },
      ),
    ).resolves.toBe(2);

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { source: StockSplitSource.MANUAL } }),
    );
    expect(upsert.mock.calls).toEqual([
      [
        [
          { ...row('A', '2026-01-02'), source: 'MASSIVE', updatedIp: null },
          { ...row('B', '2025-01-02', '3.000000'), source: 'MASSIVE', updatedIp: null },
        ],
        ['id', 'effectiveDate'],
      ],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('이번에 없는 예정 분할(미뤄지거나 취소됨)은 지운다. 종목을 주면 그 종목 안에서만 본다', async () => {
    find.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: 'A', effectiveDate: '2027-01-04' },
      { id: 'A', effectiveDate: '2027-01-11' },
    ]);

    await writer.saveCollected(StockSplitSource.KIS, [row('A', '2027-01-11')], {
      today: '2026-12-28',
      securityId: 'A',
    });

    expect(find).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'A', source: StockSplitSource.KIS, effectiveDate: MoreThanOrEqual('2026-12-28') },
      }),
    );
    expect(remove.mock.calls).toEqual([
      [{ id: 'A', effectiveDate: '2027-01-04', source: StockSplitSource.KIS }],
    ]);
  });
});
