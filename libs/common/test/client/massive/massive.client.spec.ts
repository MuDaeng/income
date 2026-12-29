import { BadGatewayException } from '@nestjs/common';
import {
  MassiveClient,
  MassiveDataNotReadyException,
} from '../../../src/client/massive/massive.client.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('MassiveClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let client: MassiveClient;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    client = new MassiveClient({
      apiKey: 'key',
      baseUrl: 'https://api.massive.com',
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('일봉 경로·쿼리와 Bearer 키로 호출하고 results를 돌려준다', async () => {
    const bar = { o: 1380, h: 1390, l: 1370, c: 1385.5, t: 1762560000000 };
    fetchMock.mockResolvedValueOnce(
      json({ ticker: 'C:USDKRW', status: 'OK', results: [bar] }),
    );

    await expect(
      client.getDailyForexBars('C:USDKRW', '2024-11-08', '2026-11-08'),
    ).resolves.toEqual([bar]);

    const [url, init] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://api.massive.com/v2/aggs/ticker/C%3AUSDKRW/range/1/day/2024-11-08/2026-11-08?adjusted=true&sort=asc&limit=50000',
    );
    expect(init?.headers).toEqual({ Authorization: 'Bearer key' });
  });

  it('results가 없으면 빈 배열', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ ticker: 'C:USDKRW', status: 'OK', resultsCount: 0 }),
    );

    await expect(
      client.getDailyForexBars('C:USDKRW', '2026-11-07', '2026-11-08'),
    ).resolves.toEqual([]);
  });

  it('미국 주식 grouped daily를 날짜 경로로 호출하고, 휴장일(results 없음)은 빈 배열', async () => {
    const bar = { T: 'AAPL', o: 1, h: 2, l: 0.5, c: 1.5, t: 0 };
    fetchMock
      .mockResolvedValueOnce(json({ status: 'OK', resultsCount: 1, results: [bar] }))
      .mockResolvedValueOnce(json({ status: 'OK', resultsCount: 0 }));

    await expect(client.getGroupedDailyStocks('2026-11-05')).resolves.toEqual([bar]);
    await expect(client.getGroupedDailyStocks('2026-11-26')).resolves.toEqual([]);
    expect((fetchMock.mock.calls[0][0] as URL).href).toBe(
      'https://api.massive.com/v2/aggs/grouped/locale/us/market/stocks/2026-11-05?adjusted=false',
    );
  });

  it('429면 Retry-After(없으면 15초)만큼 기다렸다 다시 시도한다', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(
        new Response('too many', { status: 429, headers: { 'Retry-After': '2' } }),
      )
      .mockResolvedValueOnce(new Response('too many', { status: 429 }))
      .mockResolvedValueOnce(json({ status: 'OK', results: [] }));

    const promise = client.getGroupedDailyStocks('2026-11-05');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('비정상 응답이면 상태 코드와 본문을 담아 502', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 'ERROR', error: 'Unknown API Key' }, 401),
    );

    const error = await client
      .getDailyForexBars('C:USDKRW', '2026-11-07', '2026-11-08')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadGatewayException);
    expect((error as Error).message).toContain('401');
    expect((error as Error).message).toContain('Unknown API Key');
  });

  it('요금제가 아직 공개하지 않은 날짜(403 before end of day)는 MassiveDataNotReadyException', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          status: 'NOT_AUTHORIZED',
          message: "Attempted to request today's data before end of day. Please upgrade your plan",
        },
        403,
      ),
    );

    const error = await client
      .getGroupedDailyStocks('2026-11-12')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MassiveDataNotReadyException);
    expect(error).toBeInstanceOf(BadGatewayException);
  });

  it('그 밖의 403은 일반 502', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 'NOT_AUTHORIZED' }, 403));

    const error = await client
      .getGroupedDailyStocks('2026-11-12')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadGatewayException);
    expect(error).not.toBeInstanceOf(MassiveDataNotReadyException);
  });

  it('배당은 티커·배당락일 기간·limit으로 조회하고 next_url을 따라 이어 받는다', async () => {
    const first = { id: 'E1', ticker: 'AAPL', cash_amount: 0.26, currency: 'USD', pay_date: '2026-05-14' };
    const second = { id: 'E2', ticker: 'AAPL', cash_amount: 0.27, currency: 'USD', pay_date: '2026-08-13' };
    fetchMock
      .mockResolvedValueOnce(
        json({ status: 'OK', results: [first], next_url: 'https://api.massive.com/stocks/v1/dividends?cursor=abc' }),
      )
      .mockResolvedValueOnce(json({ status: 'OK', results: [second] }));

    await expect(client.getDividends('AAPL', '2024-11-09', '2027-11-09')).resolves.toEqual([
      first,
      second,
    ]);

    const [url, init] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://api.massive.com/stocks/v1/dividends?ticker=AAPL&ex_dividend_date.gte=2024-11-09&ex_dividend_date.lte=2027-11-09&limit=5000&sort=ex_dividend_date.asc',
    );
    expect(init?.headers).toEqual({ Authorization: 'Bearer key' });
    expect((fetchMock.mock.calls[1][0] as URL).href).toBe(
      'https://api.massive.com/stocks/v1/dividends?cursor=abc',
    );
  });

  it('배당 페이지가 끝나지 않으면 일부만 돌려주지 않고 502', async () => {
    const next_url = 'https://api.massive.com/stocks/v1/dividends?cursor=abc';
    fetchMock.mockImplementation(() => Promise.resolve(json({ status: 'OK', results: [], next_url })));

    await expect(client.getDividends('AAPL', '2024-11-09', '2027-11-09')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('티커가 null이면 ticker 없이 전 종목 배당을 조회한다', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 'OK', results: [] }));

    await expect(client.getDividends(null, '2026-11-20', '2027-11-28')).resolves.toEqual([]);

    expect((fetchMock.mock.calls[0][0] as URL).href).toBe(
      'https://api.massive.com/stocks/v1/dividends?ex_dividend_date.gte=2026-11-20&ex_dividend_date.lte=2027-11-28&limit=5000&sort=ex_dividend_date.asc',
    );
  });

  it('분할은 전 종목을 분할일 이후로 조회하고 next_url을 따라 이어 받으며, 페이지가 끝나지 않으면 502', async () => {
    const split = { id: 'E1', ticker: 'NVDA', execution_date: '2026-06-10', split_from: 1, split_to: 10 };
    const next_url = 'https://api.massive.com/stocks/v1/splits?cursor=abc';
    fetchMock
      .mockResolvedValueOnce(json({ status: 'OK', results: [split], next_url }))
      .mockResolvedValueOnce(json({ status: 'OK', results: [{ ...split, id: 'E2' }] }));

    await expect(client.getSplits('2024-12-28')).resolves.toEqual([split, { ...split, id: 'E2' }]);
    expect(fetchMock.mock.calls.map(([url]) => (url as URL).href)).toEqual([
      'https://api.massive.com/stocks/v1/splits?execution_date.gte=2024-12-28&limit=5000&sort=execution_date.asc',
      next_url,
    ]);

    fetchMock.mockImplementation(() => Promise.resolve(json({ status: 'OK', results: [split], next_url })));
    await expect(client.getSplits('2024-12-28')).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('앞으로의 휴장일은 배열 그대로 돌려준다', async () => {
    const holiday = { date: '2027-01-01', exchange: 'NYSE', name: 'New Years Day', status: 'closed' };
    fetchMock.mockResolvedValueOnce(json([holiday]));

    await expect(client.getUpcomingHolidays()).resolves.toEqual([holiday]);
    expect((fetchMock.mock.calls[0][0] as URL).href).toBe(
      'https://api.massive.com/v1/marketstatus/upcoming',
    );
  });
});
