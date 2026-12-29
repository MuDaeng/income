import { Logger } from '@nestjs/common';
import {
  Currency,
  type DomesticDividendOutcome,
  type DomesticDividendRefresher,
  type PurchaseDateBalance,
  SearchType,
  type Security,
} from '@app/common';
import type { FindManyOptions, FindOperator, Repository } from 'typeorm';
import { HeldDividendRefresher } from '../../src/security/held-dividend.refresher.js';

const TODAY = new Date('2026-12-29T07:45:00+09:00');
const security = (id: string, currency = Currency.KRW) =>
  ({ id, symbol: id, currency }) as Security;
const outcome = (
  dividends: DomesticDividendOutcome[SearchType.INCOME],
  splits: DomesticDividendOutcome[SearchType.SPLIT] = { status: 'UPDATED' },
): DomesticDividendOutcome => ({
  [SearchType.INCOME]: dividends,
  [SearchType.SPLIT]: splits,
});
const UPDATED = { status: 'UPDATED' } as const;
const SKIPPED = { status: 'SKIPPED' } as const;
const FAILED = { status: 'FAILED', message: 'KIS 배당 조회 실패: 500' } as const;

describe('HeldDividendRefresher.refreshAll', () => {
  const refresh = vi.fn<DomesticDividendRefresher['refresh']>();
  const securities = [
    security('KR1'),
    security('KR2'),
    security('KR3'),
    security('KR4'),
    security('US1', Currency.USD),
  ];
  let purchases: Pick<PurchaseDateBalance, 'securityId' | 'saleDate'>[];
  const refresher = new HeldDividendRefresher(
    {
      find: () => Promise.resolve(purchases),
    } as unknown as Repository<PurchaseDateBalance>,
    {
      find: ({ where }: FindManyOptions<Security>) => {
        const { id, currency } = where as {
          id: FindOperator<string>;
          currency: Currency;
        };
        const ids = id.value as unknown as string[];
        return Promise.resolve(
          securities.filter(
            (row) => ids.includes(row.id) && row.currency === currency,
          ),
        );
      },
    } as unknown as Repository<Security>,
    { refresh } as unknown as DomesticDividendRefresher,
  );
  /** 종목 사이에 쉬는 시간을 넘기며 끝까지 실행한다 */
  const run = async () => {
    const result = refresher.refreshAll().then(
      (value) => ({ value }),
      (error: Error) => ({ error: error.message }),
    );
    await vi.runAllTimersAsync();
    return result;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    purchases = [
      { securityId: 'KR1', saleDate: null },
      { securityId: 'KR2', saleDate: null },
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('보유 중이거나 1년 안에 판 KRW 종목만 한 번씩 받는다', async () => {
    purchases = [
      { securityId: 'KR1', saleDate: null },
      { securityId: 'KR1', saleDate: '2020-01-02' },
      { securityId: 'KR2', saleDate: '2025-12-29' },
      { securityId: 'KR3', saleDate: '2025-12-28' },
      { securityId: 'US1', saleDate: null },
    ];
    refresh.mockResolvedValue(outcome(UPDATED, SKIPPED));

    await expect(run()).resolves.toEqual({
      value: {
        securities: 2,
        dividends: { updated: 2, skipped: 0, failed: 0 },
        splits: { updated: 0, skipped: 2, failed: 0 },
      },
    });
    expect(refresh.mock.calls.map(([{ id }]) => id)).toEqual(['KR1', 'KR2']);
  });

  it('한 종목이 실패해도(DB 오류 포함) 나머지를 받고 건수를 남긴다', async () => {
    purchases.push({ securityId: 'KR3', saleDate: null });
    refresh
      .mockResolvedValueOnce(outcome(FAILED))
      .mockRejectedValueOnce(new Error('DB down'))
      .mockResolvedValueOnce(outcome(UPDATED));

    await expect(run()).resolves.toEqual({
      value: {
        securities: 3,
        dividends: { updated: 1, skipped: 0, failed: 2 },
        splits: { updated: 2, skipped: 0, failed: 1 },
      },
    });
  });

  it('배당이 시도한 종목 모두에서 실패하면 끝까지 돌고 던진다 (오늘 이미 받은 종목은 성공으로 치지 않음)', async () => {
    purchases.push({ securityId: 'KR3', saleDate: null });
    refresh
      .mockResolvedValueOnce(outcome(SKIPPED, SKIPPED))
      .mockResolvedValue(outcome(FAILED));

    const { error } = (await run()) as { error: string };
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(error).toContain('국내 배당 수집이 모두 실패: KIS 배당 조회 실패: 500');
    expect(error).toContain('"failed":2');
  });

  it('모두 오늘 이미 받았거나 대상이 없으면 성공이다', async () => {
    refresh.mockResolvedValue(outcome(SKIPPED, SKIPPED));
    await expect(run()).resolves.toMatchObject({
      value: { dividends: { updated: 0, skipped: 2, failed: 0 } },
    });

    purchases = [];
    await expect(run()).resolves.toMatchObject({ value: { securities: 0 } });
  });
});
