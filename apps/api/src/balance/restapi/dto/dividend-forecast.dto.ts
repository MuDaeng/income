import { ApiProperty } from '@nestjs/swagger';
import { Currency } from '@app/common';
import type { ProjectionExclusion } from '../../dividend-projection.js';

/** PAID: 이번 달에 이미 지급됨(오늘 포함), CONFIRMED: 공시된 지급 예정, ESTIMATED: 지난 지급 기록으로 추정 */
export type DividendForecastType = 'PAID' | 'CONFIRMED' | 'ESTIMATED';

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
    enum: ['PAID', 'CONFIRMED', 'ESTIMATED'],
    description:
      'PAID: 이번 달 1일 ~ 오늘 지급된 배당, CONFIRMED: 공시된 내일 이후 배당, ESTIMATED: 지난 지급 기록으로 추정',
  })
  type: DividendForecastType;

  @ApiProperty({ description: '지급일 YYYY-MM-DD (추정이면 예상일)' })
  paymentDate: string;

  @ApiProperty({ type: String, nullable: true, description: '배당락일 YYYY-MM-DD. 추정이거나 원천에 없으면 null' })
  exDividendDate: string | null;

  @ApiProperty({
    description:
      '주당 배당금 (종목 통화, 세전). KRW는 정수(분할 환산으로 소수가 생기면 6자리), USD는 소수 6자리',
  })
  dividendPerShare: string;

  @ApiProperty({ description: '배당을 받는 수량. PAID·CONFIRMED는 배당락일, ESTIMATED는 오늘의 주식 수 기준' })
  quantity: string;

  @ApiProperty({ description: '세전 배당금 (원화, USD는 PAID면 지급일 환율, 나머지는 최신 환율로 환산)' })
  krwAmount: string;

  @ApiProperty({ description: '세후 배당금 (원화)' })
  afterTaxKrwAmount: string;
}

export class DividendForecastSummaryDto {
  @ApiProperty({ description: '이미 지급된 배당 합계 (원화, 세전). 이번 달에만 있다' })
  paidKrwAmount: string;

  @ApiProperty({ description: '공시된 지급 예정 배당 합계 (원화, 세전)' })
  confirmedKrwAmount: string;

  @ApiProperty({ description: '추정 배당 합계 (원화, 세전)' })
  estimatedKrwAmount: string;

  @ApiProperty({ description: '지급 + 확정 + 추정 (원화, 세전)' })
  krwAmount: string;

  @ApiProperty({ description: '지급 + 확정 + 추정 (원화, 세후)' })
  afterTaxKrwAmount: string;
}

export class MonthlyDividendForecastDto extends DividendForecastSummaryDto {
  @ApiProperty({ description: 'YYYY-MM' })
  month: string;

  @ApiProperty({
    type: [DividendForecastItemDto],
    description: '그 달에 지급되는 배당, 지급일순',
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

  @ApiProperty({ description: '기간의 시작일 YYYY-MM-DD (이번 달 1일)' })
  fromDate: string;

  @ApiProperty({ description: '기간의 마지막 날 YYYY-MM-DD (마지막 달 말일)' })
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
