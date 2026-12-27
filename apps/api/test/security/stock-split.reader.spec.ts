import type { StockSplit } from '@app/common';
import { In, type Repository } from 'typeorm';
import { StockSplitReader } from '../../src/security/stock-split.reader.js';

describe('StockSplitReader.findBySecurityIds', () => {
  const find = vi.fn();
  const reader = new StockSplitReader({ find } as unknown as Repository<StockSplit>);

  beforeEach(() => {
    find.mockReset();
  });

  it('종목들을 중복 없이 한 번에 읽어 종목별로 나누고, 분할이 없는 종목은 빈 배열', async () => {
    const rows = [
      { id: 'A', effectiveDate: '2025-01-02' },
      { id: 'A', effectiveDate: '2026-01-02' },
      { id: 'B', effectiveDate: '2025-06-01' },
    ];
    find.mockResolvedValue(rows);

    const splits = await reader.findBySecurityIds(['A', 'B', 'A', 'C']);

    expect(find.mock.calls).toEqual([
      [{ where: { id: In(['A', 'B', 'C']) }, order: { id: 'ASC', effectiveDate: 'ASC' } }],
    ]);
    expect(splits.of('A')).toEqual(rows.slice(0, 2));
    expect(splits.of('B')).toEqual(rows.slice(2));
    expect(splits.of('C')).toEqual([]);
  });

  it('종목이 없으면 조회하지 않는다', async () => {
    expect((await reader.findBySecurityIds([])).of('A')).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});
