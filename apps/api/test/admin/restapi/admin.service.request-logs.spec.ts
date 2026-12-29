import {
  Between,
  LessThan,
  LessThanOrEqual,
  Like,
  MoreThanOrEqual,
  type Repository,
} from 'typeorm';
import type {
  BatchHistory,
  ClientToken,
  RequestLog,
  Security,
  SecuritySearch,
  StockSplit,
  HighDividendCompany,
  TaxFreeDividend,
} from '@app/common';
import { AdminService } from '../../../src/admin/restapi/admin.service.js';

describe('AdminService.getRequestLogs', () => {
  const find = vi.fn();
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    {} as Repository<Security>,
    {} as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    { find } as unknown as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );

  beforeEach(() => {
    find.mockReset();
    find.mockResolvedValue([]);
  });

  it('필터 없이 id 최신순으로 limit건 조회한다', async () => {
    await service.getRequestLogs({ limit: 50 });

    expect(find).toHaveBeenCalledWith({
      where: {},
      order: { id: 'DESC' },
      take: 50,
    });
  });

  it('모든 필터를 조건으로 바꾼다: 날짜는 KST 하루 양 끝 포함, 상태코드 앞자리는 구간, 경로는 앞부분 일치, beforeId는 커서', async () => {
    await service.getRequestLogs({
      from: '2026-12-01',
      to: '2026-12-19',
      ip: '203.0.113.9',
      userId: 7,
      statusGroup: '4',
      path: '/balance',
      beforeId: 1000,
      limit: 20,
    });

    expect(find).toHaveBeenCalledWith({
      where: {
        // 12-01 00:00:00 KST ~ 12-19 23:59:59 KST
        requestedAt: Between(
          new Date('2026-11-30T15:00:00Z'),
          new Date('2026-12-19T14:59:59Z'),
        ),
        ip: '203.0.113.9',
        userId: 7,
        status: Between(400, 499),
        url: Like('/balance%'),
        id: LessThan(1000),
      },
      order: { id: 'DESC' },
      take: 20,
    });
  });

  it('날짜는 한쪽만 주면 그쪽만 제한한다', async () => {
    await service.getRequestLogs({ from: '2026-12-01', limit: 50 });
    await service.getRequestLogs({ to: '2026-12-19', limit: 50 });

    expect(find.mock.calls[0][0].where).toEqual({
      requestedAt: MoreThanOrEqual(new Date('2026-11-30T15:00:00Z')),
    });
    expect(find.mock.calls[1][0].where).toEqual({
      requestedAt: LessThanOrEqual(new Date('2026-12-19T14:59:59Z')),
    });
  });

  it('경로의 %·_·\\는 글자 그대로 찾도록 이스케이프한다', async () => {
    await service.getRequestLogs({ path: '/a%b_c\\d', limit: 50 });

    expect(find.mock.calls[0][0].where).toEqual({
      url: Like('/a\\%b\\_c\\\\d%'),
    });
  });

  it('statusGroup 2·5는 200~299·500~599', async () => {
    await service.getRequestLogs({ statusGroup: '2', limit: 50 });
    await service.getRequestLogs({ statusGroup: '5', limit: 50 });

    expect(find.mock.calls[0][0].where).toEqual({ status: Between(200, 299) });
    expect(find.mock.calls[1][0].where).toEqual({ status: Between(500, 599) });
  });
});
