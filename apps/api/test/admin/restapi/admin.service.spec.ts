import { BadRequestException, NotFoundException } from '@nestjs/common';
import { In, type Repository } from 'typeorm';
import {
  type BatchHistory,
  BatchStatus,
  type ClientToken,
  ClientType,
  type RequestLog,
  Currency,
  type HighDividendCompany,
  SearchType,
  type Security,
  type SecuritySearch,
  SecurityType,
  type StockSplit,
  StockSplitSource,
  type TaxFreeDividend,
} from '@app/common';
import { AdminService } from '../../../src/admin/restapi/admin.service.js';

describe('AdminService.getBatchHistories', () => {
  const find = vi.fn();
  const service = new AdminService(
    { find } as unknown as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    {} as Repository<Security>,
    {} as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );

  beforeEach(() => {
    find.mockReset();
    find.mockResolvedValue([]);
  });

  it('필터 없이 시작 시각 최신순으로 limit건 조회한다', async () => {
    await service.getBatchHistories({ limit: 20 });

    expect(find).toHaveBeenCalledWith({
      where: {},
      order: { startedAt: 'DESC', id: 'DESC' },
      take: 20,
    });
  });

  it('잡 이름·상태를 주면 그 조건으로 조회한다', async () => {
    await service.getBatchHistories({
      name: 'us-daily-prices',
      status: BatchStatus.FAILED,
      limit: 5,
    });

    expect(find).toHaveBeenCalledWith({
      where: { name: 'us-daily-prices', status: BatchStatus.FAILED },
      order: { startedAt: 'DESC', id: 'DESC' },
      take: 5,
    });
  });
});

describe('AdminService.getPriceSearches', () => {
  const findSearches = vi.fn();
  const findSecurities = vi.fn();
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    { find: findSearches } as unknown as Repository<SecuritySearch>,
    { find: findSecurities } as unknown as Repository<Security>,
    {} as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );
  const createdAt = new Date('2026-11-01T00:00:00Z');
  const updatedAt = new Date('2026-11-17T07:00:00Z');

  beforeEach(() => {
    findSearches.mockReset();
    findSecurities.mockReset();
  });

  it('PRICE 행을 최근 조회순으로 읽고 종목명·심볼을 붙여 정해진 키 순서로 돌려준다', async () => {
    findSearches.mockResolvedValue([
      { id: 'KR7005930003', type: SearchType.PRICE, lastSearchDate: '2026-11-17', fromDate: null, createdAt, updatedAt },
      { id: 'KR7000000000', type: SearchType.PRICE, lastSearchDate: '2026-11-16', fromDate: null, createdAt, updatedAt },
    ]);
    findSecurities.mockResolvedValue([{ id: 'KR7005930003', name: '삼성전자', symbol: '005930' }]);

    const result = await service.getPriceSearches();

    expect(findSearches).toHaveBeenCalledWith({
      where: { type: SearchType.PRICE },
      order: { lastSearchDate: 'DESC', id: 'ASC' },
    });
    expect(findSecurities).toHaveBeenCalledWith({
      select: { id: true, name: true, symbol: true },
      where: { id: In(['KR7005930003', 'KR7000000000']) },
    });
    expect(result).toEqual([
      { securityId: 'KR7005930003', name: '삼성전자', symbol: '005930', lastSearchDate: '2026-11-17', createdAt, updatedAt },
      { securityId: 'KR7000000000', name: null, symbol: null, lastSearchDate: '2026-11-16', createdAt, updatedAt },
    ]);
    expect(Object.keys(result[0])).toEqual([
      'securityId',
      'name',
      'symbol',
      'lastSearchDate',
      'createdAt',
      'updatedAt',
    ]);
  });

  it('PRICE 행이 없으면 종목을 조회하지 않고 빈 배열', async () => {
    findSearches.mockResolvedValue([]);

    await expect(service.getPriceSearches()).resolves.toEqual([]);
    expect(findSecurities).not.toHaveBeenCalled();
  });
});

describe('AdminService.getClientTokens', () => {
  const find = vi.fn();
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    {} as Repository<Security>,
    { find } as unknown as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );

  beforeEach(() => {
    find.mockReset();
  });

  it('토큰 값 없이 clientType·updatedAt만 최신순으로 돌려준다', async () => {
    const updatedAt = new Date('2026-11-25T23:00:00Z');
    find.mockResolvedValue([
      { clientType: ClientType.KIS, token: 'secret', createdAt: updatedAt, updatedAt },
    ]);

    const result = await service.getClientTokens();

    expect(find).toHaveBeenCalledWith({
      select: { clientType: true, updatedAt: true },
      order: { updatedAt: 'DESC', clientType: 'ASC' },
    });
    expect(result).toEqual([{ clientType: ClientType.KIS, updatedAt }]);
    expect(Object.keys(result[0])).toEqual(['clientType', 'updatedAt']);
  });

  it('토큰이 없으면 빈 배열', async () => {
    find.mockResolvedValue([]);

    await expect(service.getClientTokens()).resolves.toEqual([]);
  });
});

describe('AdminService 비과세 배당 지정', () => {
  const taxFreeDividendRepository = {
    find: vi.fn(),
    upsert: vi.fn(),
    findOneOrFail: vi.fn(),
    delete: vi.fn(),
  };
  const securityRepository = { find: vi.fn(), findOne: vi.fn() };
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    securityRepository as unknown as Repository<Security>,
    {} as Repository<ClientToken>,
    taxFreeDividendRepository as unknown as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );
  const createdAt = new Date('2026-11-30T10:00:00+09:00');
  const updatedAt = new Date('2026-11-30T11:00:00+09:00');

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('목록은 종목·시작일순으로 읽고 종목명을 붙인다 (없는 종목은 null)', async () => {
    taxFreeDividendRepository.find.mockResolvedValue([
      { id: 'KR7316140003', fromDate: '2026-01-01', toDate: null, memo: '감액배당', createdAt, updatedAt },
      { id: 'KR7316140003', fromDate: '2031-01-01', toDate: '2031-12-31', memo: null, createdAt, updatedAt },
      { id: 'KR7000000009', fromDate: '2026-01-01', toDate: null, memo: null, createdAt, updatedAt },
    ]);
    securityRepository.find.mockResolvedValue([{ id: 'KR7316140003', name: '우리금융지주' }]);

    const result = await service.getTaxFreeDividends();

    expect(taxFreeDividendRepository.find).toHaveBeenCalledWith({
      order: { id: 'ASC', fromDate: 'ASC' },
    });
    expect(securityRepository.find).toHaveBeenCalledWith({
      select: { id: true, name: true, symbol: true },
      where: { id: In(['KR7316140003', 'KR7000000009']) },
    });
    expect(result).toEqual([
      { securityId: 'KR7316140003', name: '우리금융지주', from: '2026-01-01', to: null, memo: '감액배당', createdAt, updatedAt },
      { securityId: 'KR7316140003', name: '우리금융지주', from: '2031-01-01', to: '2031-12-31', memo: null, createdAt, updatedAt },
      { securityId: 'KR7000000009', name: null, from: '2026-01-01', to: null, memo: null, createdAt, updatedAt },
    ]);
  });

  it('지정이 없으면 종목을 조회하지 않고 빈 배열', async () => {
    taxFreeDividendRepository.find.mockResolvedValue([]);

    expect(await service.getTaxFreeDividends()).toEqual([]);
    expect(securityRepository.find).not.toHaveBeenCalled();
  });

  it('등록은 (종목, 시작일)로 upsert하고, 생략한 to·memo는 null로 덮어쓴다', async () => {
    securityRepository.findOne.mockResolvedValue({ id: 'KR7316140003', name: '우리금융지주', currency: Currency.KRW });
    taxFreeDividendRepository.findOneOrFail.mockResolvedValue({
      id: 'KR7316140003', fromDate: '2026-01-01', toDate: null, memo: null, createdAt, updatedAt,
    });

    const result = await service.registerTaxFreeDividend({ securityId: 'KR7316140003', from: '2026-01-01' });

    expect(taxFreeDividendRepository.upsert).toHaveBeenCalledWith(
      [{ id: 'KR7316140003', fromDate: '2026-01-01', toDate: null, memo: null, updatedIp: null }],
      ['id', 'fromDate'],
    );
    expect(result).toEqual({
      securityId: 'KR7316140003', name: '우리금융지주', from: '2026-01-01', to: null, memo: null, createdAt, updatedAt,
    });
  });

  it('없는 종목은 404, KRW가 아닌 종목은 400이고 저장하지 않는다', async () => {
    securityRepository.findOne.mockResolvedValueOnce(null);
    await expect(
      service.registerTaxFreeDividend({ securityId: 'KR7000000009', from: '2026-01-01' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    securityRepository.findOne.mockResolvedValueOnce({ id: 'US0378331005', name: 'Apple', currency: Currency.USD });
    await expect(
      service.registerTaxFreeDividend({ securityId: 'US0378331005', from: '2026-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(taxFreeDividendRepository.upsert).not.toHaveBeenCalled();
  });

  it('삭제는 (종목, 시작일)로 지우고, 없으면 404', async () => {
    taxFreeDividendRepository.delete.mockResolvedValueOnce({ affected: 1 });
    await service.deleteTaxFreeDividend({ securityId: 'KR7316140003', from: '2026-01-01' });
    expect(taxFreeDividendRepository.delete).toHaveBeenCalledWith({ id: 'KR7316140003', fromDate: '2026-01-01' });

    taxFreeDividendRepository.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(
      service.deleteTaxFreeDividend({ securityId: 'KR7316140003', from: '2027-01-01' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('AdminService 고배당기업 지정', () => {
  const highDividendCompanyRepository = {
    find: vi.fn(),
    upsert: vi.fn(),
    findOneOrFail: vi.fn(),
    delete: vi.fn(),
  };
  const securityRepository = { find: vi.fn(), findOne: vi.fn() };
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    securityRepository as unknown as Repository<Security>,
    {} as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    {} as Repository<StockSplit>,
    highDividendCompanyRepository as unknown as Repository<HighDividendCompany>,
  );
  const createdAt = new Date('2026-12-29T10:00:00+09:00');
  const updatedAt = createdAt;
  const key = { securityId: 'KR7005930003', year: 2026 };
  const samsung = {
    id: key.securityId, name: '삼성전자', symbol: '005930', currency: Currency.KRW, type: SecurityType.STOCK,
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('목록은 연도 최신순·종목순으로 읽고 종목명·코드를 붙인다. 없으면 종목을 조회하지 않는다', async () => {
    highDividendCompanyRepository.find.mockResolvedValueOnce([
      { ...key, year: 2027, memo: null, createdAt, updatedAt },
      { ...key, memo: '공시', createdAt, updatedAt },
      { securityId: 'KR7000000009', year: 2026, memo: null, createdAt, updatedAt },
    ]);
    securityRepository.find.mockResolvedValue([samsung]);

    expect(await service.getHighDividendCompanies()).toEqual([
      { ...key, name: '삼성전자', symbol: '005930', year: 2027, memo: null, createdAt, updatedAt },
      { ...key, name: '삼성전자', symbol: '005930', memo: '공시', createdAt, updatedAt },
      { securityId: 'KR7000000009', name: null, symbol: null, year: 2026, memo: null, createdAt, updatedAt },
    ]);
    expect(highDividendCompanyRepository.find).toHaveBeenCalledWith({
      order: { year: 'DESC', securityId: 'ASC' },
    });

    highDividendCompanyRepository.find.mockResolvedValueOnce([]);
    expect(await service.getHighDividendCompanies()).toEqual([]);
    expect(securityRepository.find).toHaveBeenCalledTimes(1);
  });

  it('등록은 (종목, 연도)로 upsert하고, 생략한 memo는 null로 덮어쓴다', async () => {
    securityRepository.findOne.mockResolvedValue(samsung);
    highDividendCompanyRepository.findOneOrFail.mockResolvedValue({ ...key, memo: null, createdAt, updatedAt });

    expect(await service.registerHighDividendCompany(key)).toEqual({
      ...key, name: '삼성전자', symbol: '005930', memo: null, createdAt, updatedAt,
    });
    expect(highDividendCompanyRepository.upsert).toHaveBeenCalledWith(
      [{ ...key, memo: null, updatedIp: null }],
      ['securityId', 'year'],
    );
  });

  it('없는 종목은 404, KRW 개별주식이 아니면 400이고 저장하지 않는다', async () => {
    securityRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.registerHighDividendCompany(key)).rejects.toBeInstanceOf(NotFoundException);

    for (const security of [
      { ...samsung, currency: Currency.USD },
      { ...samsung, type: SecurityType.ETF },
      { ...samsung, type: SecurityType.REIT },
      { ...samsung, type: SecurityType.FOREIGN_STOCK },
    ]) {
      securityRepository.findOne.mockResolvedValueOnce(security);
      await expect(service.registerHighDividendCompany(key)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(highDividendCompanyRepository.upsert).not.toHaveBeenCalled();
  });

  it('삭제는 (종목, 연도)로 지우고, 없으면 404', async () => {
    highDividendCompanyRepository.delete.mockResolvedValueOnce({ affected: 1 });
    await service.deleteHighDividendCompany(key);
    expect(highDividendCompanyRepository.delete).toHaveBeenCalledWith(key);

    highDividendCompanyRepository.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(service.deleteHighDividendCompany(key)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('AdminService 주식 분할', () => {
  const securityRepository = { find: vi.fn(), findOne: vi.fn() };
  const stockSplitRepository = {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneOrFail: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
  };
  const service = new AdminService(
    {} as Repository<BatchHistory>,
    {} as Repository<SecuritySearch>,
    securityRepository as unknown as Repository<Security>,
    {} as Repository<ClientToken>,
    {} as Repository<TaxFreeDividend>,
    {} as Repository<RequestLog>,
    stockSplitRepository as unknown as Repository<StockSplit>,
    {} as Repository<HighDividendCompany>,
  );
  const createdAt = new Date('2026-12-28T10:00:00+09:00');
  const updatedAt = createdAt;
  const key = { securityId: 'US67066G1040', effectiveDate: '2024-06-10' };
  const row = {
    id: key.securityId, effectiveDate: key.effectiveDate, ratioFrom: '1.000000', ratioTo: '10.000000', createdAt, updatedAt,
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('자동 수집분도 함께 적용일 최신순으로 종목명·심볼을 붙여 돌려주고, 없으면 종목을 조회하지 않는다', async () => {
    stockSplitRepository.find.mockResolvedValueOnce([
      { ...row, source: StockSplitSource.MASSIVE },
      { ...row, id: 'KR7000000009', ratioFrom: '2.500000', ratioTo: '1.000000', source: StockSplitSource.MANUAL },
    ]);
    securityRepository.find.mockResolvedValue([{ id: key.securityId, name: 'NVIDIA', symbol: 'NVDA' }]);

    expect(await service.getStockSplits()).toEqual([
      { ...key, name: 'NVIDIA', symbol: 'NVDA', ratioFrom: '1', ratioTo: '10', source: 'MASSIVE', createdAt, updatedAt },
      { ...key, securityId: 'KR7000000009', name: null, symbol: null, ratioFrom: '2.5', ratioTo: '1', source: 'MANUAL', createdAt, updatedAt },
    ]);
    expect(stockSplitRepository.find).toHaveBeenCalledWith({
      order: { effectiveDate: 'DESC', id: 'ASC' },
    });

    stockSplitRepository.find.mockResolvedValueOnce([]);
    expect(await service.getStockSplits()).toEqual([]);
    expect(securityRepository.find).toHaveBeenCalledTimes(1);
  });

  it('등록은 MANUAL로 upsert하고, 없는 종목은 404', async () => {
    securityRepository.findOne.mockResolvedValueOnce({ id: key.securityId, name: 'NVIDIA', symbol: 'NVDA' });
    stockSplitRepository.findOneOrFail.mockResolvedValue({ ...row, source: StockSplitSource.MANUAL });

    expect(await service.registerStockSplit({ ...key, ratioFrom: '1', ratioTo: '10' })).toEqual({
      ...key, name: 'NVIDIA', symbol: 'NVDA', ratioFrom: '1', ratioTo: '10', source: 'MANUAL', createdAt, updatedAt,
    });
    expect(stockSplitRepository.upsert.mock.calls).toEqual([
      [
        [{ id: key.securityId, effectiveDate: key.effectiveDate, ratioFrom: '1', ratioTo: '10', source: 'MANUAL', updatedIp: null }],
        ['id', 'effectiveDate'],
      ],
    ]);

    securityRepository.findOne.mockResolvedValueOnce(null);
    await expect(
      service.registerStockSplit({ ...key, ratioFrom: '1', ratioTo: '10' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(stockSplitRepository.upsert).toHaveBeenCalledTimes(1);
  });

  it('삭제는 직접 등록분만: 자동 수집분은 400, 없으면 404', async () => {
    stockSplitRepository.findOne.mockResolvedValueOnce({ ...row, source: StockSplitSource.KIS });
    await expect(service.deleteStockSplit(key)).rejects.toBeInstanceOf(BadRequestException);
    stockSplitRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.deleteStockSplit(key)).rejects.toBeInstanceOf(NotFoundException);
    expect(stockSplitRepository.delete).not.toHaveBeenCalled();

    stockSplitRepository.findOne.mockResolvedValueOnce({ ...row, source: StockSplitSource.MANUAL });
    await service.deleteStockSplit(key);
    expect(stockSplitRepository.delete).toHaveBeenCalledWith({
      id: key.securityId, effectiveDate: key.effectiveDate,
    });
  });
});
