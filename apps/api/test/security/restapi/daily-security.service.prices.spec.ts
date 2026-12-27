import { NotFoundException } from '@nestjs/common';
import { Between, LessThanOrEqual } from 'typeorm';
import type { Repository } from 'typeorm';
import { Currency, DailySecurity, Security } from '@app/common';
import { DailyPriceReader } from '../../../src/security/daily-price.reader.js';
import type { SplitRatio } from '../../../src/security/stock-split.js';
import { DailySecurityService } from '../../../src/security/restapi/daily-security.service.js';
import { splitOf, stockSplitReader } from '../stock-split-providers.js';
import type { SecurityRefresher } from '../../../src/security/security.refresher.js';

const AAPL = {
  id: 'US0378331005',
  symbol: 'AAPL',
  name: '애플',
  shortenedName: '애플',
  currency: Currency.USD,
};

describe('DailySecurityService.getDailyPrices', () => {
  const findOneBy = vi.fn();
  const dailyFind = vi.fn();
  const refresh = vi.fn();
  const splits: Record<string, SplitRatio[]> = {};
  let service: DailySecurityService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new DailySecurityService(
      { findOneBy } as unknown as Repository<Security>,
      { refresh } as unknown as SecurityRefresher,
      new DailyPriceReader(
        { find: dailyFind } as unknown as Repository<DailySecurity>,
      ),
      stockSplitReader(splits),
    );
  });

  it('ISIN이 일치하는 종목의 시세를 통화별로 버려 날짜순으로 돌려준다', async () => {
    findOneBy.mockResolvedValue(AAPL);
    dailyFind.mockResolvedValue([
      {
        id: AAPL.id,
        date: '2026-11-05',
        openingPrice: '340.120000',
        closingPrice: '341.500000',
        highestPrice: '342.990000',
        lowestPrice: '339.010000',
      },
    ]);

    const result = await service.getDailyPrices({
      securityId: AAPL.id,
      from: '2026-11-01',
      to: '2026-11-06',
    });

    expect(findOneBy).toHaveBeenCalledWith({ id: AAPL.id });
    // 읽기 전에 그 종목을 온라인으로 갱신한다
    expect(refresh).toHaveBeenCalledWith(AAPL);
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(
      dailyFind.mock.invocationCallOrder[0],
    );
    expect(dailyFind).toHaveBeenCalledWith({
      where: { id: AAPL.id, date: Between('2026-11-01', '2026-11-06') },
      order: { date: 'ASC' },
    });
    expect(result).toEqual({
      security: { id: AAPL.id, symbol: 'AAPL', name: '애플', currency: Currency.USD },
      from: '2026-11-01',
      to: '2026-11-06',
      prices: [
        {
          date: '2026-11-05',
          openingPrice: '340.120000',
          closingPrice: '341.500000',
          highestPrice: '342.990000',
          lowestPrice: '339.010000',
        },
      ],
      splits: [],
    });
  });

  it('KRW 종목 가격은 정수로 버리고, 기간이 한쪽만 있으면 그쪽만 제한한다', async () => {
    findOneBy.mockResolvedValue({
      id: 'KR7476800008',
      symbol: '476800',
      name: '리츠',
      currency: Currency.KRW,
    });
    dailyFind.mockResolvedValue([
      {
        id: 'KR7476800008',
        date: '2026-11-05',
        openingPrice: '3930.000000',
        closingPrice: '3920.000000',
        highestPrice: '3945.500000',
        lowestPrice: '3910.000000',
      },
    ]);

    const result = await service.getDailyPrices({
      securityId: 'KR7476800008',
      to: '2026-11-05',
    });

    expect(dailyFind.mock.calls[0][0].where.date).toEqual(LessThanOrEqual('2026-11-05'));
    expect(result.prices[0]).toEqual({
      date: '2026-11-05',
      openingPrice: '3930',
      closingPrice: '3920',
      highestPrice: '3945',
      lowestPrice: '3910',
    });
    expect(result.from).toBeNull();
  });

  it('오늘까지 적용된 분할을 splits로 주고 가격은 바꾸지 않는다 (예정 분할은 뺀다)', async () => {
    findOneBy.mockResolvedValue(AAPL);
    splits[AAPL.id] = [splitOf('2020-08-31', '1.000000', '4.000000'), splitOf('2099-01-01')];
    dailyFind.mockResolvedValue([
      { id: AAPL.id, date: '2020-08-28', openingPrice: '504', closingPrice: '499.23', highestPrice: '505', lowestPrice: '498' },
    ]);

    const result = await service.getDailyPrices({ securityId: AAPL.id });
    delete splits[AAPL.id];

    expect(result.prices[0].closingPrice).toBe('499.230000');
    expect(result.splits).toEqual([{ effectiveDate: '2020-08-31', ratioFrom: '1', ratioTo: '4' }]);
  });

  it('기간이 없으면 날짜 조건 없이 조회한다', async () => {
    findOneBy.mockResolvedValue(AAPL);
    dailyFind.mockResolvedValue([]);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T12:00:00+09:00'));
    const result = await service.getDailyPrices({ securityId: AAPL.id });
    vi.useRealTimers();

    // 응답 from은 null, to는 오늘 (조회는 날짜 조건 없음)
    expect(result.from).toBeNull();
    expect(result.to).toBe('2026-11-28');

    expect(dailyFind.mock.calls[0][0].where).toEqual({ id: AAPL.id });
  });

  it('ISIN이 일치하는 종목이 없으면 404', async () => {
    findOneBy.mockResolvedValue(null);

    await expect(service.getDailyPrices({ securityId: 'AAPL' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(dailyFind).not.toHaveBeenCalled();
  });
});
