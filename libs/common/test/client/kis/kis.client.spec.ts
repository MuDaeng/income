import { BadGatewayException } from '@nestjs/common';
import { ClientType, type ClientToken } from '@app/common';
import type { Repository } from 'typeorm';
import { KisClient } from '../../../src/client/kis/kis.client.js';
import type { KisDividendItem } from '../../../src/client/kis/kis.types.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const item = (record_date: string): KisDividendItem => ({
  record_date,
  sht_cd: '005930',
  per_sto_divi_amt: '361',
  stk_divi_rate: '0',
  divi_pay_dt: '20260420',
  stk_div_pay_dt: '',
});
const ok = (items: KisDividendItem[]) =>
  json({ rt_cd: '0', msg_cd: 'KIOK0000', msg1: '정상', output1: items });
const tokenResponse = (token: string) =>
  json({ access_token: token, token_type: 'Bearer', expires_in: 86400 });

describe('KisClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const findOneBy = vi.fn();
  const save = vi.fn();
  const create = vi.fn((row: Partial<ClientToken>) => row);
  let client: KisClient;

  beforeEach(() => {
    fetchMock.mockReset();
    findOneBy.mockReset();
    save.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    client = new KisClient(
      {
        appKey: 'app-key',
        appSecret: 'app-secret',
        baseUrl: 'https://openapi.koreainvestment.com:9443',
      },
      { findOneBy, save, create } as unknown as Repository<ClientToken>,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const headersOf = (call: number) =>
    fetchMock.mock.calls[call][1]?.headers as Record<string, string>;

  it('저장된 토큰으로 배당일정을 조회하고, 토큰을 새로 발급하지 않는다', async () => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    fetchMock.mockResolvedValueOnce(ok([item('20251231')]));

    await expect(client.getDividends('005930', '20241109', '20271109')).resolves.toEqual([
      item('20251231'),
    ]);

    expect(findOneBy).toHaveBeenCalledWith({ clientType: ClientType.KIS });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/uapi/domestic-stock/v1/ksdinfo/dividend?CTS=&GB1=0&F_DT=20241109&T_DT=20271109&SHT_CD=005930&HIGH_GB=',
    );
    expect(headersOf(0)).toMatchObject({
      authorization: 'Bearer stored',
      appkey: 'app-key',
      appsecret: 'app-secret',
      tr_id: 'HHKDB669102C0',
      custtype: 'P',
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('액면분할·병합 일정을 종목별로 조회한다', async () => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    const change = {
      record_date: '20250218', sht_cd: '000000', inter_bf_face_amt: '000000500', inter_af_face_amt: '000002500', list_dt: '2025/02/20',
    };
    fetchMock.mockResolvedValueOnce(
      json({ rt_cd: '0', msg_cd: 'KIOK0000', msg1: '정상', output1: [change] }),
    );

    await expect(client.getFaceValueChanges('000000', '20000101', '20271228')).resolves.toEqual([change]);
    expect((fetchMock.mock.calls[0][0] as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/uapi/domestic-stock/v1/ksdinfo/rev-split?SHT_CD=000000&CTS=&F_DT=20000101&T_DT=20271228&MARKET_GB=0',
    );
    expect(headersOf(0).tr_id).toBe('HHKDB669105C0');
  });

  it('저장된 토큰이 없으면 발급해 client_token에 저장한 뒤 조회한다', async () => {
    findOneBy.mockResolvedValue(null);
    fetchMock.mockResolvedValueOnce(tokenResponse('issued')).mockResolvedValueOnce(ok([]));

    await client.getDividends('005930', '20241109', '20271109');

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0];
    expect((tokenUrl as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/oauth2/tokenP',
    );
    expect(JSON.parse(tokenInit?.body as string)).toEqual({
      grant_type: 'client_credentials',
      appkey: 'app-key',
      appsecret: 'app-secret',
    });
    expect(save).toHaveBeenCalledWith({ clientType: ClientType.KIS, token: 'issued' });
    expect(headersOf(1).authorization).toBe('Bearer issued');
  });

  it.each([
    ['401', json({ error: 'unauthorized' }, 401)],
    [
      '만료 msg_cd(EGW00123)',
      json({ rt_cd: '1', msg_cd: 'EGW00123', msg1: '기간이 만료된 token 입니다.' }, 500),
    ],
  ])('%s이면 토큰을 재발급·저장하고 한 번 다시 조회한다', async (_, expired) => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'old' });
    fetchMock
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(tokenResponse('new'))
      .mockResolvedValueOnce(ok([item('20251231')]));

    await expect(client.getDividends('005930', '20241109', '20271109')).resolves.toHaveLength(1);

    expect(save).toHaveBeenCalledWith({ clientType: ClientType.KIS, token: 'new' });
    expect(headersOf(2).authorization).toBe('Bearer new');
  });

  it('새 토큰도 401이면 더 재시도하지 않고 502', async () => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'old' });
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(tokenResponse('new'))
      .mockResolvedValueOnce(json({}, 401));

    await expect(client.getDividends('005930', '20241109', '20271109')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rt_cd가 0이 아니면 502', async () => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    fetchMock.mockResolvedValueOnce(json({ rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '오류' }));

    await expect(client.getDividends('005930', '20241109', '20271109')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('tr_cont가 M이면 CTS를 넘겨 이어서 조회한다', async () => {
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    fetchMock
      .mockResolvedValueOnce(
        json(
          { rt_cd: '0', msg_cd: '', msg1: '', output1: [item('20241231')], CTS: 'NEXT ' },
          200,
          { tr_cont: 'M' },
        ),
      )
      .mockResolvedValueOnce(ok([item('20251231')]));

    await expect(client.getDividends('005930', '20241109', '20271109')).resolves.toHaveLength(2);

    expect((fetchMock.mock.calls[1][0] as URL).searchParams.get('CTS')).toBe('NEXT');
    expect(headersOf(1).tr_cont).toBe('N');

    // 끝나지 않으면 일부만 돌려주지 않고 502
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        json({ rt_cd: '0', msg_cd: '', msg1: '', output1: [item('20241231')], CTS: 'NEXT' }, 200, {
          tr_cont: 'M',
        }),
      ),
    );
    await expect(client.getDividends('005930', '20241109', '20271109')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});

describe('KisClient.getDailyPrices', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const findOneBy = vi.fn();
  const save = vi.fn();
  const create = vi.fn((row: Partial<ClientToken>) => row);
  let client: KisClient;

  const bar = {
    stck_bsop_date: '20261116',
    stck_oprc: '70000',
    stck_hgpr: '71000',
    stck_lwpr: '69500',
    stck_clpr: '70500',
  };

  beforeEach(() => {
    fetchMock.mockReset();
    findOneBy.mockReset();
    save.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    client = new KisClient(
      {
        appKey: 'app-key',
        appSecret: 'app-secret',
        baseUrl: 'https://openapi.koreainvestment.com:9443',
      },
      { findOneBy, save, create } as unknown as Repository<ClientToken>,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('국내주식기간별시세를 일봉·원주가로 조회한다', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ rt_cd: '0', msg_cd: 'MCA00000', msg1: '정상', output2: [bar] }),
    );

    await expect(client.getDailyPrices('005930', '20261116', '20261116')).resolves.toEqual([
      bar,
    ]);

    const [url, init] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice?FID_COND_MRKT_DIV_CODE=J&FID_INPUT_ISCD=005930&FID_INPUT_DATE_1=20261116&FID_INPUT_DATE_2=20261116&FID_PERIOD_DIV_CODE=D&FID_ORG_ADJ_PRC=1',
    );
    expect(init?.headers).toMatchObject({
      authorization: 'Bearer stored',
      tr_id: 'FHKST03010100',
      custtype: 'P',
    });
  });

  it('시세가 없어 빈 객체가 오면 빈 배열', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ rt_cd: '0', msg_cd: 'MCA00000', msg1: '정상', output2: [{}] }),
    );

    await expect(client.getDailyPrices('005930', '20261115', '20261115')).resolves.toEqual([]);
  });

  it('토큰이 만료면 재발급해 한 번 다시 조회한다', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(tokenResponse('new'))
      .mockResolvedValueOnce(json({ rt_cd: '0', msg_cd: '', msg1: '', output2: [bar] }));

    await expect(client.getDailyPrices('005930', '20261116', '20261116')).resolves.toHaveLength(1);
    expect(save).toHaveBeenCalledWith({ clientType: ClientType.KIS, token: 'new' });
  });

  it('rt_cd가 0이 아니면 502', async () => {
    fetchMock.mockResolvedValueOnce(json({ rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '오류' }));

    await expect(client.getDailyPrices('005930', '20261116', '20261116')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});

describe('KisClient.getOverseasDailyPrices', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const findOneBy = vi.fn();
  let client: KisClient;

  const bar = { xymd: '20261127', clos: '358.5400', open: '358.2100', high: '359.5000', low: '355.6400' };

  beforeEach(() => {
    fetchMock.mockReset();
    findOneBy.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    findOneBy.mockResolvedValue({ clientType: ClientType.KIS, token: 'stored' });
    client = new KisClient(
      { appKey: 'app-key', appSecret: 'app-secret', baseUrl: 'https://openapi.koreainvestment.com:9443' },
      { findOneBy } as unknown as Repository<ClientToken>,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('거래소·티커·기준일로 일봉(원주가)을 조회하고 날짜·종가가 있는 행만 돌려준다', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ rt_cd: '0', msg_cd: 'MCA00000', msg1: '정상', output2: [bar, {}] }),
    );

    await expect(client.getOverseasDailyPrices('NAS', 'AAPL', '20261127')).resolves.toEqual([bar]);

    const [url, init] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/uapi/overseas-price/v1/quotations/dailyprice?AUTH=&EXCD=NAS&SYMB=AAPL&GUBN=0&BYMD=20261127&MODP=0',
    );
    expect(init?.headers).toMatchObject({ authorization: 'Bearer stored', tr_id: 'HHDFS76240000' });
  });

  it('거래소가 맞지 않아 output2가 비면 빈 배열', async () => {
    fetchMock.mockResolvedValueOnce(json({ rt_cd: '0', msg_cd: 'MCA00000', msg1: '정상', output2: [] }));

    await expect(client.getOverseasDailyPrices('NAS', 'KO', '20261127')).resolves.toEqual([]);
  });

  it('휴장일은 기준일부터 한 번만 부르고, 뒤가 더 있어도(tr_cont M) 이어 받지 않는다', async () => {
    const day = { bass_dt: '20261231', wday_dvsn_cd: '05', bzdy_yn: 'Y', tr_day_yn: 'Y', opnd_yn: 'N', sttl_day_yn: 'N' };
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ rt_cd: '0', msg_cd: 'KIOK0500', msg1: '조회가 계속됩니다', ctx_area_nk: 'next', output: [day] }),
        { headers: { tr_cont: 'M' } },
      ),
    );

    await expect(client.getMarketDays('20261229')).resolves.toEqual([day]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://openapi.koreainvestment.com:9443/uapi/domestic-stock/v1/quotations/chk-holiday?BASS_DT=20261229&CTX_AREA_NK=&CTX_AREA_FK=',
    );
    expect(init?.headers).toMatchObject({ tr_id: 'CTCA0903R' });
  });
});
