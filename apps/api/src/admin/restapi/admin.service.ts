import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Between, In, LessThan, Like, Repository } from 'typeorm';
import {
  BatchHistory,
  ClientToken,
  Currency,
  dateRangeFilter,
  escapeLike,
  HighDividendCompany,
  parseKstDateTime,
  RequestLog,
  SearchType,
  Security,
  SecuritySearch,
  StockSplit,
  StockSplitSource,
  TaxFreeDividend,
  upsertInChunks,
} from '@app/common';
import { isDomesticStock } from '../../security/domestic-stock.js';
import type { BatchHistoryItemDto } from './dto/batch-history.dto.js';
import type { BatchHistoryRequest } from './dto/batch-history.schema.js';
import type { ClientTokenItemDto } from './dto/client-token.dto.js';
import type { HighDividendCompanyItemDto } from './dto/high-dividend-company.dto.js';
import type {
  HighDividendCompanyKeyRequest,
  RegisterHighDividendCompanyRequest,
} from './dto/high-dividend-company.schema.js';
import type { PriceSearchItemDto } from './dto/price-search.dto.js';
import type { RequestLogItemDto } from './dto/request-log.dto.js';
import type { RequestLogRequest } from './dto/request-log.schema.js';
import type { StockSplitItemDto } from './dto/stock-split.dto.js';
import type {
  RegisterStockSplitRequest,
  StockSplitKeyRequest,
} from './dto/stock-split.schema.js';
import type { TaxFreeDividendItemDto } from './dto/tax-free-dividend.dto.js';
import type {
  RegisterTaxFreeDividendRequest,
  TaxFreeDividendKeyRequest,
} from './dto/tax-free-dividend.schema.js';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(BatchHistory)
    private readonly batchHistoryRepository: Repository<BatchHistory>,
    @InjectRepository(SecuritySearch)
    private readonly securitySearchRepository: Repository<SecuritySearch>,
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    @InjectRepository(ClientToken)
    private readonly clientTokenRepository: Repository<ClientToken>,
    @InjectRepository(TaxFreeDividend)
    private readonly taxFreeDividendRepository: Repository<TaxFreeDividend>,
    @InjectRepository(RequestLog)
    private readonly requestLogRepository: Repository<RequestLog>,
    @InjectRepository(StockSplit)
    private readonly stockSplitRepository: Repository<StockSplit>,
    @InjectRepository(HighDividendCompany)
    private readonly highDividendCompanyRepository: Repository<HighDividendCompany>,
  ) {}

  /** 배치 실행 이력, 시작 시각 최신순 limit건. name·status를 주면 그 조건으로 거른다 */
  getBatchHistories(
    input: BatchHistoryRequest,
  ): Promise<BatchHistoryItemDto[]> {
    const { name, status, limit } = input;
    return this.batchHistoryRepository.find({
      where: {
        ...(name ? { name } : {}),
        ...(status ? { status } : {}),
      },
      order: { startedAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  /**
   * API 요청 기록, id 최신순 limit건. from/to는 요청 날짜(KST) 기준 양 끝 포함,
   * path는 url 앞부분 일치, beforeId는 커서(그 id보다 작은 행만)
   */
  getRequestLogs(input: RequestLogRequest): Promise<RequestLogItemDto[]> {
    const { from, to, ip, userId, statusGroup, path, beforeId, limit } = input;
    const requestedAt = dateRangeFilter(
      from ? parseKstDateTime(`${from}T00:00:00`) : undefined,
      to ? parseKstDateTime(`${to}T23:59:59`) : undefined,
    );
    const group = statusGroup ? Number(statusGroup) * 100 : null;
    return this.requestLogRepository.find({
      where: {
        ...(requestedAt ? { requestedAt } : {}),
        ...(ip ? { ip } : {}),
        ...(userId ? { userId } : {}),
        ...(group ? { status: Between(group, group + 99) } : {}),
        ...(path ? { url: Like(`${escapeLike(path)}%`) } : {}),
        ...(beforeId ? { id: LessThan(beforeId) } : {}),
      },
      order: { id: 'DESC' },
      take: limit,
    });
  }

  /** 종목별 일별 시세(PRICE) 조회 이력: lastSearchDate 최신순, 같으면 종목 id순 */
  async getPriceSearches(): Promise<PriceSearchItemDto[]> {
    const searches = await this.securitySearchRepository.find({
      where: { type: SearchType.PRICE },
      order: { lastSearchDate: 'DESC', id: 'ASC' },
    });
    if (searches.length === 0) {
      return [];
    }
    const securities = await this.securitiesOf(searches.map((search) => search.id));
    return searches.map((search) => ({
      securityId: search.id,
      name: securities.get(search.id)?.name ?? null,
      symbol: securities.get(search.id)?.symbol ?? null,
      lastSearchDate: search.lastSearchDate,
      createdAt: search.createdAt,
      updatedAt: search.updatedAt,
    }));
  }

  /** 외부 API 토큰별 마지막 발급(저장) 시각, 최신순. 토큰 값은 읽지 않는다 */
  async getClientTokens(): Promise<ClientTokenItemDto[]> {
    const tokens = await this.clientTokenRepository.find({
      select: { clientType: true, updatedAt: true },
      order: { updatedAt: 'DESC', clientType: 'ASC' },
    });
    return tokens.map(({ clientType, updatedAt }) => ({
      clientType,
      updatedAt,
    }));
  }

  /** 비과세 배당(감액배당) 지정 목록: 종목 id, 시작 기준일 순 */
  async getTaxFreeDividends(): Promise<TaxFreeDividendItemDto[]> {
    const ranges = await this.taxFreeDividendRepository.find({
      order: { id: 'ASC', fromDate: 'ASC' },
    });
    if (ranges.length === 0) {
      return [];
    }
    const securities = await this.securitiesOf(ranges.map((range) => range.id));
    return ranges.map((range) =>
      toTaxFreeDividendItem(range, securities.get(range.id)?.name ?? null),
    );
  }

  /**
   * 비과세 배당 기간 등록. KRW 종목만 (USD는 미국 원천징수라 해당 없음).
   * 같은 종목·시작 기준일이 있으면 마지막 기준일·메모를 덮어쓴다 (생략하면 null로)
   */
  async registerTaxFreeDividend(
    input: RegisterTaxFreeDividendRequest,
  ): Promise<TaxFreeDividendItemDto> {
    const { securityId, from, to, memo } = input;
    const security = await this.securityRepository.findOne({
      select: { id: true, name: true, currency: true },
      where: { id: securityId },
    });
    if (!security) {
      throw new NotFoundException(`종목을 찾을 수 없습니다: ${securityId}`);
    }
    if (security.currency !== Currency.KRW) {
      throw new BadRequestException(
        '비과세 배당은 원화(KRW) 종목만 지정할 수 있습니다.',
      );
    }
    await upsertInChunks(
      this.taxFreeDividendRepository,
      [
        {
          id: securityId,
          fromDate: from,
          toDate: to ?? null,
          memo: memo ?? null,
        },
      ],
      ['id', 'fromDate'],
    );
    const saved = await this.taxFreeDividendRepository.findOneOrFail({
      where: { id: securityId, fromDate: from },
    });
    return toTaxFreeDividendItem(saved, security.name);
  }

  /** 비과세 배당 기간 하나 삭제. 없으면 404 */
  async deleteTaxFreeDividend(input: TaxFreeDividendKeyRequest): Promise<void> {
    const { affected } = await this.taxFreeDividendRepository.delete({
      id: input.securityId,
      fromDate: input.from,
    });
    if (!affected) {
      throw new NotFoundException('비과세 배당 지정을 찾을 수 없습니다.');
    }
  }

  /** 고배당기업 지정 목록: 배당 지급연도 최신순, 같으면 종목 id순 */
  async getHighDividendCompanies(): Promise<HighDividendCompanyItemDto[]> {
    const companies = await this.highDividendCompanyRepository.find({
      order: { year: 'DESC', securityId: 'ASC' },
    });
    if (companies.length === 0) {
      return [];
    }
    const securities = await this.securitiesOf(
      companies.map(({ securityId }) => securityId),
    );
    return companies.map((company) =>
      toHighDividendCompanyItem(company, securities.get(company.securityId)),
    );
  }

  /**
   * 고배당기업 지정 등록. KRW 개별주식만 (ETF·리츠·외국 법인은 법에서 제외, isDomesticStock).
   * 같은 종목·연도가 있으면 메모를 덮어쓴다 (생략하면 null로)
   */
  async registerHighDividendCompany(
    input: RegisterHighDividendCompanyRequest,
  ): Promise<HighDividendCompanyItemDto> {
    const { securityId, year, memo } = input;
    const security = await this.securityRepository.findOne({
      select: { id: true, name: true, symbol: true, currency: true, type: true },
      where: { id: securityId },
    });
    if (!security) {
      throw new NotFoundException(`종목을 찾을 수 없습니다: ${securityId}`);
    }
    if (!isDomesticStock(security)) {
      throw new BadRequestException(
        '고배당기업은 원화(KRW) 개별주식만 지정할 수 있습니다. (ETF·리츠 등 제외)',
      );
    }
    await upsertInChunks(
      this.highDividendCompanyRepository,
      [{ securityId, year, memo: memo ?? null }],
      ['securityId', 'year'],
    );
    const saved = await this.highDividendCompanyRepository.findOneOrFail({
      where: { securityId, year },
    });
    return toHighDividendCompanyItem(saved, security);
  }

  /** 고배당기업 지정 하나 삭제. 없으면 404 */
  async deleteHighDividendCompany(input: HighDividendCompanyKeyRequest): Promise<void> {
    const { affected } = await this.highDividendCompanyRepository.delete({
      securityId: input.securityId,
      year: input.year,
    });
    if (!affected) {
      throw new NotFoundException('고배당기업 지정을 찾을 수 없습니다.');
    }
  }

  /** 주식 분할·병합 목록 (자동 수집분 포함): 적용일 최신순, 같으면 종목 id순 */
  async getStockSplits(): Promise<StockSplitItemDto[]> {
    const splits = await this.stockSplitRepository.find({
      order: { effectiveDate: 'DESC', id: 'ASC' },
    });
    if (splits.length === 0) {
      return [];
    }
    const securities = await this.securitiesOf(splits.map((split) => split.id));
    return splits.map((split) =>
      toStockSplitItem(split, securities.get(split.id)),
    );
  }

  /**
   * 분할·병합 직접 등록 (자동 수집에 없는 ETF 분할·무상증자·오래된 분할). KRW·USD 모두 가능하고 출처는 MANUAL이다.
   * 같은 종목·적용일이 있으면 자동 수집분도 덮어쓰고, 그 뒤로 자동 수집이 바꾸지 않는다.
   * 잘못 수집된 분할은 1:1로 등록하면 없는 것과 같다
   */
  async registerStockSplit(
    input: RegisterStockSplitRequest,
  ): Promise<StockSplitItemDto> {
    const { securityId, effectiveDate, ratioFrom, ratioTo } = input;
    const security = await this.securityRepository.findOne({
      select: { id: true, name: true, symbol: true },
      where: { id: securityId },
    });
    if (!security) {
      throw new NotFoundException(`종목을 찾을 수 없습니다: ${securityId}`);
    }
    await upsertInChunks(
      this.stockSplitRepository,
      [
        {
          id: securityId,
          effectiveDate,
          ratioFrom,
          ratioTo,
          source: StockSplitSource.MANUAL,
        },
      ],
      ['id', 'effectiveDate'],
    );
    const saved = await this.stockSplitRepository.findOneOrFail({
      where: { id: securityId, effectiveDate },
    });
    return toStockSplitItem(saved, security);
  }

  /** 직접 등록한 분할 하나 삭제. 없으면 404, 자동 수집분이면 400 (지워도 다음 수집 때 다시 생긴다) */
  async deleteStockSplit(input: StockSplitKeyRequest): Promise<void> {
    const key = { id: input.securityId, effectiveDate: input.effectiveDate };
    const split = await this.stockSplitRepository.findOne({ where: key });
    if (!split) {
      throw new NotFoundException('주식 분할을 찾을 수 없습니다.');
    }
    if (split.source !== StockSplitSource.MANUAL) {
      throw new BadRequestException(
        '자동 수집한 분할은 삭제할 수 없습니다. 적용하지 않으려면 1:1 비율로 등록하세요.',
      );
    }
    await this.stockSplitRepository.delete(key);
  }

  /** 종목 id → 이름·심볼 Map (SecuritySearch는 Security와 관계가 없고, TaxFreeDividend·HighDividendCompany·StockSplit은 표시용 값만 필요해 따로 읽는다). 없는 종목은 빠진다 */
  private async securitiesOf(
    ids: string[],
  ): Promise<Map<string, SecurityLabel>> {
    const securities = await this.securityRepository.find({
      select: { id: true, name: true, symbol: true },
      where: { id: In([...new Set(ids)]) },
    });
    return new Map(securities.map((security) => [security.id, security]));
  }
}

/** 목록에 보여 줄 종목 정보 */
type SecurityLabel = Pick<Security, 'name' | 'symbol'>;

const toStockSplitItem = (
  split: StockSplit,
  security: SecurityLabel | undefined,
): StockSplitItemDto => ({
  securityId: split.id,
  name: security?.name ?? null,
  symbol: security?.symbol ?? null,
  effectiveDate: split.effectiveDate,
  ratioFrom: new Decimal(split.ratioFrom).toString(),
  ratioTo: new Decimal(split.ratioTo).toString(),
  source: split.source,
  createdAt: split.createdAt,
  updatedAt: split.updatedAt,
});

const toHighDividendCompanyItem = (
  company: HighDividendCompany,
  security: SecurityLabel | undefined,
): HighDividendCompanyItemDto => ({
  securityId: company.securityId,
  name: security?.name ?? null,
  symbol: security?.symbol ?? null,
  year: company.year,
  memo: company.memo,
  createdAt: company.createdAt,
  updatedAt: company.updatedAt,
});

const toTaxFreeDividendItem = (
  range: TaxFreeDividend,
  name: string | null,
): TaxFreeDividendItemDto => ({
  securityId: range.id,
  name,
  from: range.fromDate,
  to: range.toDate,
  memo: range.memo,
  createdAt: range.createdAt,
  updatedAt: range.updatedAt,
});
