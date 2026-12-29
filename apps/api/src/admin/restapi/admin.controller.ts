import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from './admin.guard.js';
import { AdminService } from './admin.service.js';
import { BatchHistoryItemDto } from './dto/batch-history.dto.js';
import {
  type BatchHistoryRequest,
  batchHistorySchema,
} from './dto/batch-history.schema.js';
import { ClientTokenItemDto } from './dto/client-token.dto.js';
import { HighDividendCompanyItemDto } from './dto/high-dividend-company.dto.js';
import {
  type HighDividendCompanyKeyRequest,
  highDividendCompanyKeySchema,
  type RegisterHighDividendCompanyRequest,
  registerHighDividendCompanySchema,
} from './dto/high-dividend-company.schema.js';
import { PriceSearchItemDto } from './dto/price-search.dto.js';
import { RequestLogItemDto } from './dto/request-log.dto.js';
import {
  type RequestLogRequest,
  requestLogSchema,
} from './dto/request-log.schema.js';
import { StockSplitItemDto } from './dto/stock-split.dto.js';
import {
  type RegisterStockSplitRequest,
  registerStockSplitSchema,
  type StockSplitKeyRequest,
  stockSplitKeySchema,
} from './dto/stock-split.schema.js';
import { TaxFreeDividendItemDto } from './dto/tax-free-dividend.dto.js';
import {
  type RegisterTaxFreeDividendRequest,
  registerTaxFreeDividendSchema,
  type TaxFreeDividendKeyRequest,
  taxFreeDividendKeySchema,
} from './dto/tax-free-dividend.schema.js';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('batch-histories')
  @ApiOperation({
    summary: '배치 실행 이력 조회 (관리자): 시작 시각 최신순, 잡 이름·상태로 필터',
  })
  @ApiOkResponse({ type: [BatchHistoryItemDto] })
  getBatchHistories(
    @Query({ schema: batchHistorySchema }) query: BatchHistoryRequest,
  ): Promise<BatchHistoryItemDto[]> {
    return this.adminService.getBatchHistories(query);
  }

  @Get('request-logs')
  @ApiOperation({
    summary:
      'API 요청 기록 조회 (관리자): id 최신순, 날짜·IP·사용자·상태코드 앞자리·경로 앞부분으로 필터, beforeId 커서',
  })
  @ApiOkResponse({ type: [RequestLogItemDto] })
  getRequestLogs(
    @Query({ schema: requestLogSchema }) query: RequestLogRequest,
  ): Promise<RequestLogItemDto[]> {
    return this.adminService.getRequestLogs(query);
  }

  @Get('security-searches/price')
  @ApiOperation({
    summary:
      '종목별 일별 시세 조회 이력 (관리자): SecuritySearch type=PRICE의 lastSearchDate, 최근 조회순',
  })
  @ApiOkResponse({ type: [PriceSearchItemDto] })
  getPriceSearches(): Promise<PriceSearchItemDto[]> {
    return this.adminService.getPriceSearches();
  }

  @Get('client-tokens')
  @ApiOperation({
    summary:
      '외부 API 토큰 마지막 갱신 시각 조회 (관리자): clientType, updatedAt, 최신순',
  })
  @ApiOkResponse({ type: [ClientTokenItemDto] })
  getClientTokens(): Promise<ClientTokenItemDto[]> {
    return this.adminService.getClientTokens();
  }

  @Get('tax-free-dividends')
  @ApiOperation({
    summary:
      '비과세 배당(감액배당) 지정 목록 (관리자): 종목 + 배당 기준일 기간, 종목·시작일순',
  })
  @ApiOkResponse({ type: [TaxFreeDividendItemDto] })
  getTaxFreeDividends(): Promise<TaxFreeDividendItemDto[]> {
    return this.adminService.getTaxFreeDividends();
  }

  @Post('tax-free-dividends')
  @ApiOperation({
    summary:
      '비과세 배당(감액배당) 기간 등록 (관리자): 배당 기준일이 그 기간인 배당은 세금 0. KRW 종목만, 같은 종목·시작일이면 덮어씀',
  })
  @ApiCreatedResponse({ type: TaxFreeDividendItemDto })
  registerTaxFreeDividend(
    @Body({ schema: registerTaxFreeDividendSchema })
    body: RegisterTaxFreeDividendRequest,
  ): Promise<TaxFreeDividendItemDto> {
    return this.adminService.registerTaxFreeDividend(body);
  }

  @Delete('tax-free-dividends')
  @HttpCode(204)
  @ApiOperation({
    summary: '비과세 배당(감액배당) 기간 삭제 (관리자): 종목 + 시작 기준일',
  })
  deleteTaxFreeDividend(
    @Query({ schema: taxFreeDividendKeySchema })
    query: TaxFreeDividendKeyRequest,
  ): Promise<void> {
    return this.adminService.deleteTaxFreeDividend(query);
  }

  @Get('high-dividend-companies')
  @ApiOperation({
    summary:
      '고배당기업 지정 목록 (관리자): 종목 + 배당 지급연도, 연도 최신순·종목순',
  })
  @ApiOkResponse({ type: [HighDividendCompanyItemDto] })
  getHighDividendCompanies(): Promise<HighDividendCompanyItemDto[]> {
    return this.adminService.getHighDividendCompanies();
  }

  @Post('high-dividend-companies')
  @ApiOperation({
    summary:
      '고배당기업 등록 (관리자): 그 해에 지급된 그 종목의 배당을 분리과세 신청 대상으로 본다. KRW 개별주식만(ETF·리츠 등은 400), 같은 종목·연도면 메모를 덮어씀',
  })
  @ApiCreatedResponse({ type: HighDividendCompanyItemDto })
  registerHighDividendCompany(
    @Body({ schema: registerHighDividendCompanySchema })
    body: RegisterHighDividendCompanyRequest,
  ): Promise<HighDividendCompanyItemDto> {
    return this.adminService.registerHighDividendCompany(body);
  }

  @Delete('high-dividend-companies')
  @HttpCode(204)
  @ApiOperation({
    summary: '고배당기업 지정 삭제 (관리자): 종목 + 배당 지급연도',
  })
  deleteHighDividendCompany(
    @Query({ schema: highDividendCompanyKeySchema })
    query: HighDividendCompanyKeyRequest,
  ): Promise<void> {
    return this.adminService.deleteHighDividendCompany(query);
  }

  @Get('stock-splits')
  @ApiOperation({
    summary:
      '주식 분할·병합 목록 (관리자): 자동 수집분(KIS·MASSIVE)과 직접 등록분(MANUAL), 적용일 최신순',
  })
  @ApiOkResponse({ type: [StockSplitItemDto] })
  getStockSplits(): Promise<StockSplitItemDto[]> {
    return this.adminService.getStockSplits();
  }

  @Post('stock-splits')
  @ApiOperation({
    summary:
      '주식 분할·병합 등록 (관리자): 옛 ratioFrom주 → 새 ratioTo주. KRW·USD 종목, 같은 종목·적용일이면 자동 수집분도 덮어씀',
  })
  @ApiCreatedResponse({ type: StockSplitItemDto })
  registerStockSplit(
    @Body({ schema: registerStockSplitSchema }) body: RegisterStockSplitRequest,
  ): Promise<StockSplitItemDto> {
    return this.adminService.registerStockSplit(body);
  }

  @Delete('stock-splits')
  @HttpCode(204)
  @ApiOperation({
    summary:
      '주식 분할·병합 삭제 (관리자): 종목 + 적용일. 직접 등록분만 (자동 수집분은 400)',
  })
  deleteStockSplit(
    @Query({ schema: stockSplitKeySchema }) query: StockSplitKeyRequest,
  ): Promise<void> {
    return this.adminService.deleteStockSplit(query);
  }
}
