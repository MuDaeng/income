import type { StockSplit } from '@app/common';
import type { SplitRatio } from '../../src/security/stock-split.js';
import { StockSplitReader } from '../../src/security/stock-split.reader.js';

/** 테스트용 분할 하나 (기본 10:1 분할) */
export const splitOf = (
  effectiveDate: string,
  ratioFrom = '1.000000',
  ratioTo = '10.000000',
): SplitRatio => ({ effectiveDate, ratioFrom, ratioTo });

/** 종목 id별 분할을 돌려주는 StockSplitReader. 기본은 분할 없음. vi.resetAllMocks에 지워지지 않는 일반 함수 */
export const stockSplitReader = (
  splits: Record<string, SplitRatio[]> = {},
): StockSplitReader =>
  ({
    findBySecurityIds: () =>
      Promise.resolve({
        of: (securityId: string) => (splits[securityId] ?? []) as StockSplit[],
      }),
  }) as unknown as StockSplitReader;

/** StockSplitReader 자리에 넣는 provider. splits를 테스트에서 바꾸면 그대로 반영된다 */
export const stockSplitProvider = (splits?: Record<string, SplitRatio[]>) => ({
  provide: StockSplitReader,
  useValue: stockSplitReader(splits),
});
