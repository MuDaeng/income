import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/restapi/current-user.decorator.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { BalanceService } from './balance.service.js';
import {
  type BulkSellBalanceRequest,
  bulkSellBalanceSchema,
} from './dto/bulk-sell-balance.schema.js';
import { CapitalGainsService } from './capital-gains.service.js';
import { CapitalGainsResponse } from './dto/capital-gains.dto.js';
import {
  type CapitalGainsRequest,
  capitalGainsSchema,
} from './dto/capital-gains.schema.js';
import { BulkRegisterBalanceKisResponse } from './dto/bulk-register-balance-kis.dto.js';
import {
  type BulkRegisterBalanceKisRequest,
  bulkRegisterBalanceKisSchema,
} from './dto/bulk-register-balance-kis.schema.js';
import { BulkRegisterBalanceKiwoomResponse } from './dto/bulk-register-balance-kiwoom.dto.js';
import {
  type BulkRegisterBalanceKiwoomRequest,
  bulkRegisterBalanceKiwoomSchema,
} from './dto/bulk-register-balance-kiwoom.schema.js';
import { BulkRegisterBalanceTossResponse } from './dto/bulk-register-balance-toss.dto.js';
import {
  type BulkRegisterBalanceTossRequest,
  bulkRegisterBalanceTossSchema,
} from './dto/bulk-register-balance-toss.schema.js';
import {
  type DeletePurchaseRequest,
  deletePurchaseSchema,
} from './dto/delete-purchase.schema.js';
import { DividendForecastResponse } from './dto/dividend-forecast.dto.js';
import {
  type DividendForecastRequest,
  dividendForecastSchema,
} from './dto/dividend-forecast.schema.js';
import { DividendForecastService } from './dividend-forecast.service.js';
import { DividendHistoryResponse } from './dto/dividend-history.dto.js';
import {
  type DividendHistoryRequest,
  dividendHistorySchema,
} from './dto/dividend-history.schema.js';
import { DividendHistoryService } from './dividend-history.service.js';
import { DividendMetricsResponse } from './dto/dividend-metrics.dto.js';
import {
  type DividendMetricsRequest,
  dividendMetricsSchema,
} from './dto/dividend-metrics.schema.js';
import { DividendMetricsService } from './dividend-metrics.service.js';
import { MonthlyBalanceResponse } from './dto/monthly-balance.dto.js';
import {
  type MonthlyBalanceRequest,
  monthlyBalanceSchema,
} from './dto/monthly-balance.schema.js';
import { MonthlyBalanceService } from './monthly-balance.service.js';
import { PeriodReturnResponse } from './dto/period-return.dto.js';
import {
  type PeriodReturnRequest,
  periodReturnSchema,
} from './dto/period-return.schema.js';
import { type UpdateSaleRequest, updateSaleSchema } from './dto/update-sale.schema.js';
import { PeriodReturnService } from './period-return.service.js';
import { PurchaseBalanceResponse } from './dto/purchase-balance.dto.js';
import { PurchaseHistoryResponse } from './dto/purchase-history.dto.js';
import {
  type PurchaseHistoryRequest,
  purchaseHistorySchema,
} from './dto/purchase-history.schema.js';
import { IntegratedBalanceResponse } from './dto/integrated-balance.dto.js';
import {
  type IntegratedBalanceRequest,
  integratedBalanceSchema,
} from './dto/integrated-balance.schema.js';
import {
  type RegisterBalanceRequest,
  registerBalanceSchema,
} from './dto/register-balance.schema.js';
import {
  type SellBalanceRequest,
  sellBalanceSchema,
} from './dto/sell-balance.schema.js';
import {
  type UpdateExchangeRateRequest,
  updateExchangeRateSchema,
} from './dto/update-exchange-rate.schema.js';
import {
  type UpdatePurchaseAccountRequest,
  updatePurchaseAccountSchema,
} from './dto/update-purchase-account.schema.js';

@ApiTags('balance')
@Controller('balance')
export class BalanceController {
  constructor(
    private readonly balanceService: BalanceService,
    private readonly dividendHistoryService: DividendHistoryService,
    private readonly periodReturnService: PeriodReturnService,
    private readonly monthlyBalanceService: MonthlyBalanceService,
    private readonly capitalGainsService: CapitalGainsService,
    private readonly dividendMetricsService: DividendMetricsService,
    private readonly dividendForecastService: DividendForecastService,
  ) {}

  @Post()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매수 잔고 등록: 종목·매수일 시세 검증 후 사용자 잔고와 매수일별 잔고 등록',
  })
  @ApiCreatedResponse({ type: PurchaseBalanceResponse })
  register(
    @CurrentUser() user: AuthUser,
    @Body({ schema: registerBalanceSchema }) body: RegisterBalanceRequest,
  ): Promise<PurchaseBalanceResponse> {
    return this.balanceService.registerBalance(user, body);
  }

  @Post('sale')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매도 등록: 매수분(매수일·sequence)의 전량 또는 일부를 매도일로 매도 처리',
  })
  @ApiCreatedResponse({ type: PurchaseBalanceResponse })
  sell(
    @CurrentUser() user: AuthUser,
    @Body({ schema: sellBalanceSchema }) body: SellBalanceRequest,
  ): Promise<PurchaseBalanceResponse> {
    return this.balanceService.sellBalance(user, body);
  }

  @Post('sale/bulk')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '계좌별 일괄매도: 계좌(accountId, 없으면 그 증권사의 첫 계좌)의 미매도 매수분(매도일 이전 매수)을 매수일 최근 순으로 수량만큼 매도',
  })
  @ApiCreatedResponse({ type: [PurchaseBalanceResponse] })
  bulkSell(
    @CurrentUser() user: AuthUser,
    @Body({ schema: bulkSellBalanceSchema }) body: BulkSellBalanceRequest,
  ): Promise<PurchaseBalanceResponse[]> {
    return this.balanceService.bulkSellBalance(user, body);
  }

  @Post('toss')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Toss 거래내역으로 Toss 계좌 잔고 일괄 재등록: 그 계좌 매수분 삭제 → 빌려주기 출고·반환 상쇄 → BUY·입고 등록(시세 검증 없음) → SELL·실제 출고 LIFO 매도',
  })
  @ApiCreatedResponse({ type: BulkRegisterBalanceTossResponse })
  bulkRegisterToss(
    @CurrentUser() user: AuthUser,
    @Body({ schema: bulkRegisterBalanceTossSchema })
    body: BulkRegisterBalanceTossRequest,
  ): Promise<BulkRegisterBalanceTossResponse> {
    return this.balanceService.bulkRegisterToss(user, body);
  }

  @Post('kis')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '한국투자증권 주문체결내역으로 한국투자증권 계좌 하나의 잔고 일괄 재등록: 그 계좌 매수분 삭제 → 매수 등록(시세 검증 없음, USD는 주문일 환율) → 매도 LIFO. 계좌가 여럿이면 계좌마다 호출',
  })
  @ApiCreatedResponse({ type: BulkRegisterBalanceKisResponse })
  bulkRegisterKis(
    @CurrentUser() user: AuthUser,
    @Body({ schema: bulkRegisterBalanceKisSchema })
    body: BulkRegisterBalanceKisRequest,
  ): Promise<BulkRegisterBalanceKisResponse> {
    return this.balanceService.bulkRegisterKis(user, body);
  }

  @Post('kiwoom')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '키움증권 매매 거래내역으로 키움증권 계좌 하나의 잔고 일괄 재등록: 그 계좌 매수분 삭제 → 매수 등록(시세 검증 없음, USD는 거래일 환율) → 매도 LIFO. 계좌가 여럿이면 계좌마다 호출',
  })
  @ApiCreatedResponse({ type: BulkRegisterBalanceKiwoomResponse })
  bulkRegisterKiwoom(
    @CurrentUser() user: AuthUser,
    @Body({ schema: bulkRegisterBalanceKiwoomSchema })
    body: BulkRegisterBalanceKiwoomRequest,
  ): Promise<BulkRegisterBalanceKiwoomResponse> {
    return this.balanceService.bulkRegisterKiwoom(user, body);
  }

  @Get()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '통합잔고 조회: 종목별 매입평균가·평가금액(원화/외화)·수익률과 한국/미국/전체 합계 (accountId를 주면 그 계좌 매수분만, 없으면 전체)',
  })
  @ApiOkResponse({ type: IntegratedBalanceResponse })
  getIntegratedBalance(
    @CurrentUser() user: AuthUser,
    @Query({ schema: integratedBalanceSchema }) query: IntegratedBalanceRequest,
  ): Promise<IntegratedBalanceResponse> {
    return this.balanceService.getIntegratedBalance(user, query);
  }

  @Get('purchases')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '종목 매수 내역 조회: 매수일 최신순 수량·매수일·매도일·매수가·구매환율(USD), 매도 행의 매도가(없으면 종가로 추정)와 매매손익',
  })
  @ApiOkResponse({ type: PurchaseHistoryResponse })
  getPurchases(
    @CurrentUser() user: AuthUser,
    @Query({ schema: purchaseHistorySchema }) query: PurchaseHistoryRequest,
  ): Promise<PurchaseHistoryResponse> {
    return this.balanceService.getPurchases(user, query);
  }

  @Patch('purchases')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매수분 구매 환율 수정: 종목·매수일·sequence로 매수분 하나의 환율 변경(USD 종목만), null이면 저장 환율 삭제',
  })
  @ApiOkResponse({ type: PurchaseBalanceResponse })
  updateExchangeRate(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateExchangeRateSchema }) body: UpdateExchangeRateRequest,
  ): Promise<PurchaseBalanceResponse> {
    return this.balanceService.updateExchangeRate(user, body);
  }

  @Patch('purchases/account')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매수분 계좌 이동: 종목·매수일·sequence로 매수분 하나를 내 다른 계좌로 옮김 (매도된 행도 가능, 타사 이전 등)',
  })
  @ApiOkResponse({ type: PurchaseBalanceResponse })
  updatePurchaseAccount(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updatePurchaseAccountSchema })
    body: UpdatePurchaseAccountRequest,
  ): Promise<PurchaseBalanceResponse> {
    return this.balanceService.updatePurchaseAccount(user, body);
  }

  @Patch('purchases/sale')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매도 행의 매도가·매도 환율 수정: 종목·매수일·sequence로 매도 행 하나를 고침, salePrice가 null이면 다시 매도일 종가로 추정',
  })
  @ApiOkResponse({ type: PurchaseBalanceResponse })
  updateSale(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateSaleSchema }) body: UpdateSaleRequest,
  ): Promise<PurchaseBalanceResponse> {
    return this.balanceService.updateSale(user, body);
  }

  @Delete('purchases')
  @HttpCode(204)
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '매수 내역 삭제(오등록 정정): 종목·매수일·sequence로 매수분 하나 삭제, 남은 매수분이 없으면 보유 종목에서도 제거',
  })
  @ApiNoContentResponse()
  deletePurchase(
    @CurrentUser() user: AuthUser,
    @Query({ schema: deletePurchaseSchema }) query: DeletePurchaseRequest,
  ): Promise<void> {
    return this.balanceService.deletePurchase(user, query);
  }

  @Get('dividends')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '배당금 내역 조회: 배당락일 전날 보유수량 × 주당배당금, USD는 지급일 환율로 원화 환산, 기간 총배당금과 월별 내역 (accountId를 주면 그 계좌 보유분만)',
  })
  @ApiOkResponse({ type: DividendHistoryResponse })
  getDividendHistory(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dividendHistorySchema }) query: DividendHistoryRequest,
  ): Promise<DividendHistoryResponse> {
    return this.dividendHistoryService.getDividendHistory(user, query);
  }

  @Get('dividend-metrics')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '배당 지표 조회: 현재 보유 종목별 최근 12개월 주당 배당·예상 연배당·YOC(매입가 대비 배당률)·현재 배당률·배당 성장률(세전)과 합계 (accountId를 주면 그 계좌 보유분만)',
  })
  @ApiOkResponse({ type: DividendMetricsResponse })
  getDividendMetrics(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dividendMetricsSchema }) query: DividendMetricsRequest,
  ): Promise<DividendMetricsResponse> {
    return this.dividendMetricsService.getDividendMetrics(user, query);
  }

  @Get('dividend-forecast')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '이번 달부터 12개월 예상 배당 조회: 이번 달에 지급된 배당, 공시된 배당(확정), 지난 지급 기록으로 추정한 배당을 월별로, 세전·세후와 월평균 세후 배당 (accountId를 주면 그 계좌 보유분만)',
  })
  @ApiOkResponse({ type: DividendForecastResponse })
  getDividendForecast(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dividendForecastSchema }) query: DividendForecastRequest,
  ): Promise<DividendForecastResponse> {
    return this.dividendForecastService.getDividendForecast(user, query);
  }

  @Get('returns')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '기간 총수익률 조회: 종료일 보유분 평가수익 + 기간 매매손익 + 기간 배당금, 기준금액 대비 수익금·수익률 (from 생략 = 처음부터, to 생략 = 오늘, accountId를 주면 그 계좌만)',
  })
  @ApiOkResponse({ type: PeriodReturnResponse })
  getPeriodReturn(
    @CurrentUser() user: AuthUser,
    @Query({ schema: periodReturnSchema }) query: PeriodReturnRequest,
  ): Promise<PeriodReturnResponse> {
    return this.periodReturnService.getPeriodReturn(user, query);
  }

  @Get('monthly')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '월말별 원금·평가금액·누적 매매손익·누적배당금 조회 (from~to 년월, 이번 달은 오늘 기준, 월별 합계 + 종목별, accountId를 주면 그 계좌만)',
  })
  @ApiOkResponse({ type: MonthlyBalanceResponse })
  getMonthlyBalance(
    @CurrentUser() user: AuthUser,
    @Query({ schema: monthlyBalanceSchema }) query: MonthlyBalanceRequest,
  ): Promise<MonthlyBalanceResponse> {
    return this.monthlyBalanceService.getMonthlyBalance(user, query);
  }

  @Get('capital-gains')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      '해외주식 양도소득세 추정: 일반 계좌의 USD 종목 매도분, 결제일 기준 연도, 계좌별 선입선출, 연 250만원 공제 후 22% (수수료 미반영, year 생략 = 올해)',
  })
  @ApiOkResponse({ type: CapitalGainsResponse })
  getCapitalGains(
    @CurrentUser() user: AuthUser,
    @Query({ schema: capitalGainsSchema }) query: CapitalGainsRequest,
  ): Promise<CapitalGainsResponse> {
    return this.capitalGainsService.getCapitalGains(user, query);
  }
}
