import { ApiProperty } from '@nestjs/swagger';
import { Currency } from '@app/common';
import { ReinvestedReturnDto } from './reinvested-return.dto.js';

/**
 * 기간 총수익률 응답 DTO. 금액·수량은 decimal 문자열.
 * 원화 금액은 정수, 외화(USD) 금액은 소수 6자리로 버림. 수익률은 퍼센트(소수 2자리 버림).
 */
export class EvaluationItemDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ enum: Currency, description: '종목 통화' })
  currency: Currency;

  @ApiProperty({ description: '종료일 보유 수량 (기간 중 전량 매도면 0)' })
  quantity: string;

  @ApiProperty({ type: String, nullable: true, description: '기준금액에 쓴 시작일 전날(이전 최근) 종가, 종목 통화 (시작일 전 매수분이 없거나 시세가 없어 원금으로 대신했으면 null)' })
  startClosingPrice: string | null;

  @ApiProperty({ type: String, nullable: true, description: '시작 종가 기준일 YYYY-MM-DD' })
  startPriceDate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '종료일(이전 최근) 종가, 종목 통화 (보유 수량 0이면 null). 국내 종목은 15:30 전이면 당일 대신 전날 종가' })
  closingPrice: string | null;

  @ApiProperty({ type: String, nullable: true, description: '종가 기준일 YYYY-MM-DD' })
  priceDate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '외화 원금 (KRW 종목은 null)' })
  usdPurchaseAmount: string | null;

  @ApiProperty({ type: String, nullable: true, description: '외화 기준금액 (KRW 종목은 null)' })
  usdBaseAmount: string | null;

  @ApiProperty({ type: String, nullable: true, description: '외화 평가금액 (KRW 종목은 null)' })
  usdEvaluationAmount: string | null;

  @ApiProperty({ description: '원화 원금 (USD는 매수분마다 저장된 구매 환율, 없으면 매수일 환율로 환산)' })
  krwPurchaseAmount: string;

  @ApiProperty({ description: '원화 기준금액: 시작일 전 매수분은 시작일 전날(이전 최근) 종가 × 수량(USD는 시작일 전날 환율), 기간 중(시작일 당일 포함) 매수분은 원금' })
  krwBaseAmount: string;

  @ApiProperty({ description: '원화 평가금액 (USD는 종료일 환율로 환산)' })
  krwEvaluationAmount: string;

  @ApiProperty({ description: '기간 평가 수익금 (원화) = 평가금액 − 기준금액' })
  profit: string;

  @ApiProperty({ description: '기준금액 대비 평가 수익률(%)' })
  returnRate: string;
}

export class EvaluationSummaryDto {
  @ApiProperty({ description: '원금 합계 (원화)' })
  purchaseAmount: string;

  @ApiProperty({ description: '기준금액 합계 (원화)' })
  baseAmount: string;

  @ApiProperty({ description: '평가금액 합계 (원화)' })
  evaluationAmount: string;

  @ApiProperty({ description: '기간 평가 수익금 합계 (원화) = 평가금액 − 기준금액' })
  profit: string;

  @ApiProperty({ description: '기준금액 대비 평가 수익률(%)' })
  returnRate: string;
}

export class EvaluationSectionDto {
  @ApiProperty({ type: [EvaluationItemDto] })
  items: EvaluationItemDto[];

  @ApiProperty({ type: EvaluationSummaryDto })
  total: EvaluationSummaryDto;
}

export class DividendSumItemDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ enum: Currency, description: '종목 통화' })
  currency: Currency;

  @ApiProperty({ type: String, nullable: true, description: '기간 달러 배당금 합계 (KRW 종목은 null)' })
  usdAmount: string | null;

  @ApiProperty({ description: '기간 원화 배당금 합계 (USD는 지급일 환율 환산, 환율 없는 건 제외)' })
  krwAmount: string;

  @ApiProperty({ type: String, nullable: true, description: '기간 세후 달러 배당금 합계 (KRW 종목은 null)' })
  afterTaxUsdAmount: string | null;

  @ApiProperty({ description: '기간 세후 원화 배당금 합계 (일반 계좌만 과세, 환율 없는 건 제외)' })
  afterTaxKrwAmount: string;
}

export class DividendSumSummaryDto {
  @ApiProperty({ description: '달러 배당금 합계' })
  usdAmount: string;

  @ApiProperty({ description: '원화 배당금 합계 (USD 원화 환산 포함)' })
  krwAmount: string;

  @ApiProperty({ description: '세후 달러 배당금 합계' })
  afterTaxUsdAmount: string;

  @ApiProperty({ description: '세후 원화 배당금 합계 (USD 원화 환산 포함)' })
  afterTaxKrwAmount: string;
}

export class DividendSumSectionDto {
  @ApiProperty({ type: [DividendSumItemDto] })
  items: DividendSumItemDto[];

  @ApiProperty({ type: DividendSumSummaryDto })
  total: DividendSumSummaryDto;
}

export class TotalReturnItemDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ description: '원금 (원화)' })
  purchaseAmount: string;

  @ApiProperty({ description: '기준금액 (원화): 시작일 전 매수분은 시작일 전날 평가금액, 기간 중(시작일 당일 포함) 매수분은 원금' })
  baseAmount: string;

  @ApiProperty({ description: '평가금액 (원화)' })
  evaluationAmount: string;

  @ApiProperty({ description: '배당금 합계 (원화)' })
  dividendAmount: string;

  @ApiProperty({ description: '평가금액 + 배당금 (원화)' })
  totalAmount: string;

  @ApiProperty({ description: '기간 수익금 = 평가금액 + 배당금 − 기준금액' })
  profit: string;

  @ApiProperty({ description: '기준금액 대비 수익률(%)' })
  returnRate: string;

  @ApiProperty({ description: '세후 배당금 합계 (원화)' })
  afterTaxDividendAmount: string;

  @ApiProperty({ description: '평가금액 + 세후 배당금 (원화)' })
  afterTaxTotalAmount: string;

  @ApiProperty({ description: '세후 수익금 = 평가금액 + 세후 배당금 − 기준금액' })
  afterTaxProfit: string;

  @ApiProperty({ description: '세후 수익률(%)' })
  afterTaxReturnRate: string;
}

export class TotalReturnSummaryDto {
  @ApiProperty({ description: '원금 합계 (원화)' })
  purchaseAmount: string;

  @ApiProperty({ description: '기준금액 합계 (원화)' })
  baseAmount: string;

  @ApiProperty({ description: '평가금액 합계 (원화)' })
  evaluationAmount: string;

  @ApiProperty({ description: '배당금 합계 (원화)' })
  dividendAmount: string;

  @ApiProperty({ description: '평가금액 + 배당금 합계 (원화)' })
  totalAmount: string;

  @ApiProperty({ description: '기간 수익금 합계 = 평가금액 + 배당금 − 기준금액' })
  profit: string;

  @ApiProperty({ description: '기준금액 대비 수익률(%)' })
  returnRate: string;

  @ApiProperty({ description: '세후 배당금 합계 (원화)' })
  afterTaxDividendAmount: string;

  @ApiProperty({ description: '평가금액 + 세후 배당금 합계 (원화)' })
  afterTaxTotalAmount: string;

  @ApiProperty({ description: '세후 수익금 합계' })
  afterTaxProfit: string;

  @ApiProperty({ description: '세후 수익률(%)' })
  afterTaxReturnRate: string;
}

export class TotalReturnSectionDto {
  @ApiProperty({ type: [TotalReturnItemDto] })
  items: TotalReturnItemDto[];

  @ApiProperty({ type: TotalReturnSummaryDto })
  total: TotalReturnSummaryDto;
}

export class PeriodReturnResponse {
  @ApiProperty({ type: String, nullable: true, description: '조회 시작일 (입력값, 생략하면 null = 처음부터)' })
  from: string | null;

  @ApiProperty({ description: '조회 종료일 = 평가 기준일 (생략하면 오늘, Asia/Seoul)' })
  to: string;

  @ApiProperty({ type: String, nullable: true, description: '평가에 쓴 USD 환율 (종료일 이전 최근 종가, USD 보유 없으면 null)' })
  exchangeRate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '환율 기준일 YYYY-MM-DD' })
  exchangeRateDate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '시작일 전 매수한 USD 보유분의 기준금액에 쓴 USD 환율 (시작일 전날 이전 최근, 해당 보유분 없으면 null)' })
  startExchangeRate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '시작 환율 기준일 YYYY-MM-DD' })
  startExchangeRateDate: string | null;

  @ApiProperty({ type: EvaluationSectionDto, description: '평가금액 정보 (종료일 보유분)' })
  evaluation: EvaluationSectionDto;

  @ApiProperty({ type: DividendSumSectionDto, description: '기간 배당금 정보' })
  dividend: DividendSumSectionDto;

  @ApiProperty({ type: TotalReturnSectionDto, description: '평가금액 + 배당금 총합 정보' })
  total: TotalReturnSectionDto;

  @ApiProperty({
    type: ReinvestedReturnDto,
    nullable: true,
    description:
      '배당 전액 재투자 기준 합계 (reinvested=true일 때, 아니면 null). 기간 세후 배당금을 기준금액 합계에서 빼 순투입 원금을 구한다. 종목별 값은 없음 (배당이 어느 종목에 재투자됐는지 모름)',
  })
  reinvested: ReinvestedReturnDto | null;
}
