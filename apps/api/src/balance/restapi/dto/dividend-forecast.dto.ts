import { ApiProperty } from '@nestjs/swagger';
import { Currency } from '@app/common';
import type { ForecastDividend } from '../../dividend-forecast.calculator.js';
import type { ProjectionExclusion } from '../../dividend-projection.js';

/** 예상 배당 응답 DTO. 원화 금액은 정수 문자열(버림), 합계는 항목 값(버림 후)의 합 */
export class DividendForecastItemDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목 심볼 (화면 표시용)' })
  symbol: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ enum: Currency, description: '종목 통화' })
  currency: Currency;

  @ApiProperty({
    enum: ['CONFIRMED', 'ESTIMATED'],
    description: 'CONFIRMED: 공시된 배당, ESTIMATED: 지난 지급 기록으로 추정',
  })
  type: ForecastDividend['type'];

  @ApiProperty({ description: '지급일 YYYY-MM-DD (추정이면 예상일)' })
  paymentDate: string;

  @ApiProperty({ type: String, nullable: true, description: '배당락일 YYYY-MM-DD. 추정이거나 원천에 없으면 null' })
  exDividendDate: string | null;

  @ApiProperty({
    description:
      '주당 배당금 (종목 통화, 세전). KRW는 정수(분할 환산으로 소수가 생기면 6자리), USD는 소수 6자리',
  })
  dividendPerShare: string;

  @ApiProperty({ description: '배당을 받는 수량. 확정은 배당락일, 추정은 오늘의 주식 수 기준' })
  quantity: string;

  @ApiProperty({ description: '세전 배당금 (원화, USD는 최신 환율로 환산)' })
  krwAmount: string;

  @ApiProperty({ description: '세후 배당금 (원화)' })
  afterTaxKrwAmount: string;
}

export class DividendForecastSummaryDto {
  @ApiProperty({ description: '공시된 배당 합계 (원화, 세전)' })
  confirmedKrwAmount: string;

  @ApiProperty({ description: '추정 배당 합계 (원화, 세전)' })
  estimatedKrwAmount: string;

  @ApiProperty({ description: '확정 + 추정 (원화, 세전)' })
  krwAmount: string;

  @ApiProperty({ description: '확정 + 추정 (원화, 세후)' })
  afterTaxKrwAmount: string;
}

export class MonthlyDividendForecastDto extends DividendForecastSummaryDto {
  @ApiProperty({ description: 'YYYY-MM' })
  month: string;

  @ApiProperty({
    type: [DividendForecastItemDto],
    description: '지급일순. 마지막 달에는 그다음 달 toDate까지의 지급분도 들어간다',
  })
  items: DividendForecastItemDto[];
}

export class ExcludedSecurityDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목 심볼 (화면 표시용)' })
  symbol: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({
    enum: ['UNKNOWN_CYCLE', 'PAYMENT_STOPPED'],
    description:
      'UNKNOWN_CYCLE: 지급 기록이 1번뿐이라 주기를 모름, PAYMENT_STOPPED: 주기의 2배 넘게 지급이 없음',
  })
  reason: ProjectionExclusion;
}

export class DividendForecastResponse {
  @ApiProperty({ description: '첫 달 YYYY-MM (이번 달, 한국 시간)' })
  from: string;

  @ApiProperty({ description: '마지막 달 YYYY-MM (첫 달 + 11개월)' })
  to: string;

  @ApiProperty({ description: '예상 기간의 시작일 YYYY-MM-DD (오늘)' })
  fromDate: string;

  @ApiProperty({ description: '예상 기간의 마지막 날 YYYY-MM-DD (1년 뒤 전날)' })
  toDate: string;

  @ApiProperty({ type: [MonthlyDividendForecastDto], description: '항상 12개 (배당이 없는 달은 0)' })
  months: MonthlyDividendForecastDto[];

  @ApiProperty({ type: DividendForecastSummaryDto })
  total: DividendForecastSummaryDto;

  @ApiProperty({ description: '월평균 세후 배당 (원화) = 세후 합계 ÷ 12' })
  afterTaxMonthlyAverage: string;

  @ApiProperty({
    type: [ExcludedSecurityDto],
    description: '보유 중이지만 추정하지 않은 종목 (공시된 배당은 그대로 들어간다). 배당 기록이 없는 종목은 넣지 않는다',
  })
  excludedSecurities: ExcludedSecurityDto[];
}
