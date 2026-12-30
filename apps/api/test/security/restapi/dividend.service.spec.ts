import {
  Currency,
  type Dividend,
  DividendType,
  type Security,
  type SplitRatio,
} from '@app/common';
import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { DividendService } from '../../../src/security/restapi/dividend.service.js';
import { splitOf, stockSplitReader } from '../stock-split-providers.js';
import type { SecurityRefresher } from '../../../src/security/security.refresher.js';

describe('DividendService', () => {
  const dividendFind = vi.fn();
  const findOneBy = vi.fn();
  const refresh = vi.fn();
  const splits: Record<string, SplitRatio[]> = {};
  let service: DividendService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new DividendService(
      { find: dividendFind } as unknown as Repository<Dividend>,
      { findOneBy } as unknown as Repository<Security>,
      { refresh } as unknown as SecurityRefresher,
      stockSplitReader(splits),
    );
  });

  it('현금배당을 지급월별로 합산해 월 오름차순으로 돌려준다', async () => {
    const security = { id: 'US1', symbol: 'O', name: '리얼티인컴', currency: Currency.USD };
    findOneBy.mockResolvedValue(security);
    dividendFind.mockResolvedValue([
      { id: 'US1', paymentDate: '2026-01-15', amount: '0.263000' },
      { id: 'US1', paymentDate: '2026-01-30', amount: '0.100000' },
      { id: 'US1', paymentDate: '2026-02-14', amount: '0.264000' },
    ]);

    const result = await service.getMonthlyDividends({ securityId: 'US1' });

    expect(refresh).toHaveBeenCalledWith(security);
    expect(dividendFind).toHaveBeenCalledWith({
      where: { id: 'US1', type: DividendType.MONEY },
      order: { paymentDate: 'ASC' },
    });
    expect(result).toEqual({
      security,
      months: [
        { month: '2026-01', amount: '0.363000', adjustedAmount: '0.363000', count: 2 },
        { month: '2026-02', amount: '0.264000', adjustedAmount: '0.264000', count: 1 },
      ],
    });
  });

  it('한날 나눠 준 배당은 금액을 모두 더하고 횟수는 한 번으로 센다', async () => {
    findOneBy.mockResolvedValue({ id: 'US1', symbol: 'FCX', name: 'n', currency: Currency.USD });
    dividendFind.mockResolvedValue([
      { id: 'US1', paymentDate: '2026-05-01', amount: '0.075000', sequence: 1 },
      { id: 'US1', paymentDate: '2026-05-01', amount: '0.075000', sequence: 2 },
    ]);

    const result = await service.getMonthlyDividends({ securityId: 'US1' });

    expect(result.months).toEqual([{ month: '2026-05', amount: '0.150000', adjustedAmount: '0.150000', count: 1 }]);
  });

  it('KRW 종목은 정수로 버린다', async () => {
    findOneBy.mockResolvedValue({
      id: 'KR1',
      symbol: '1',
      name: 'n',
      currency: Currency.KRW,
    });
    dividendFind.mockResolvedValue([
      { id: 'KR1', paymentDate: '2026-03-31', amount: '361.900000' },
    ]);

    const result = await service.getMonthlyDividends({ securityId: 'KR1' });

    expect(result.months).toEqual([{ month: '2026-03', amount: '361', adjustedAmount: '361', count: 1 }]);
  });

  it('adjustedAmount는 배당락일 기준 금액을 오늘 주식 수 기준으로 환산한다 (분할 전 1/10)', async () => {
    findOneBy.mockResolvedValue({ id: 'KR2', symbol: '2', name: 'n', currency: Currency.KRW });
    splits.KR2 = [splitOf('2026-04-10')];
    dividendFind.mockResolvedValue([
      // 지급은 분할 뒤지만 배당락이 분할 전
      { id: 'KR2', noticeDate: '2026-03-31', exDividendDate: '2026-03-30', paymentDate: '2026-04-20', amount: '1005.000000' },
      { id: 'KR2', noticeDate: '2026-06-30', exDividendDate: '2026-06-29', paymentDate: '2026-07-20', amount: '110.000000' },
    ]);

    const result = await service.getMonthlyDividends({ securityId: 'KR2' });

    expect(result.months).toEqual([
      { month: '2026-04', amount: '1005', adjustedAmount: '100.500000', count: 1 },
      { month: '2026-07', amount: '110', adjustedAmount: '110', count: 1 },
    ]);
  });

  it('종목이 없으면 404', async () => {
    findOneBy.mockResolvedValue(null);

    await expect(
      service.getMonthlyDividends({ securityId: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(dividendFind).not.toHaveBeenCalled();
  });
});

