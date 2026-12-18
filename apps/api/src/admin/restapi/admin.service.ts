import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThan, Like, Repository } from 'typeorm';
import {
  BatchHistory,
  ClientToken,
  Currency,
  dateRangeFilter,
  parseKstDateTime,
  RequestLog,
  SearchType,
  Security,
  SecuritySearch,
  TaxFreeDividend,
  upsertInChunks,
} from '@app/common';
import type { BatchHistoryItemDto } from './dto/batch-history.dto.js';
import type { BatchHistoryRequest } from './dto/batch-history.schema.js';
import type { ClientTokenItemDto } from './dto/client-token.dto.js';
import type { PriceSearchItemDto } from './dto/price-search.dto.js';
import type { RequestLogItemDto } from './dto/request-log.dto.js';
import type { RequestLogRequest } from './dto/request-log.schema.js';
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
    const names = await this.securityNamesOf(searches.map((search) => search.id));
    return searches.map((search) => ({
      securityId: search.id,
      name: names.get(search.id) ?? null,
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
    const names = await this.securityNamesOf(ranges.map((range) => range.id));
    return ranges.map((range) =>
      toTaxFreeDividendItem(range, names.get(range.id) ?? null),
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

  /** 종목 id → 이름 Map (SecuritySearch·TaxFreeDividend는 Security와 관계가 없어 따로 읽는다). 없는 종목은 빠진다 */
  private async securityNamesOf(ids: string[]): Promise<Map<string, string>> {
    const securities = await this.securityRepository.find({
      select: { id: true, name: true },
      where: { id: In([...new Set(ids)]) },
    });
    return new Map(securities.map(({ id, name }) => [id, name]));
  }
}

/** LIKE 패턴에서 %·_·\\를 글자 그대로 찾도록 이스케이프 (MySQL 기본 ESCAPE '\\') */
const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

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
