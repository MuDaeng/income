import { ApiProperty } from '@nestjs/swagger';
import { Currency } from '@app/common';

/**
 * 배당금 내역 응답 DTO. 금액·수량은 모두 decimal 문자열.
 * 원화 금액은 정수, 외화(USD) 금액은 소수 6자리로 버림.
 */
export class DividendItemDto {
  @ApiProperty({ description: '종목 코드' })
  securityId: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ enum: Currency, description: '종목 통화' })
  currency: Currency;

  @ApiProperty({ description: '배당 기준일 YYYY-MM-DD' })
  noticeDate: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '배당락일 YYYY-MM-DD. 전날까지 매수하고 이 날 이후(당일 포함) 매도한 수량으로 계산. 예전에 저장된 배당은 null(기준일 보유 수량으로 계산)',
  })
  exDividendDate: string | null;

  @ApiProperty({ description: '배당 지급일 YYYY-MM-DD' })
  paymentDate: string;

  @ApiProperty({ description: '주당 배당금 (종목 통화, 배당락일 주식 수 기준)' })
  perShareAmount: string;

  @ApiProperty({
    description: '배당을 받을 권리가 있는 수량 (배당락일 전날 보유 수량, 배당락일이 없으면 기준일 보유 수량). 분할은 배당락일(없으면 기준일) 주식 수 기준으로 반영',
  })
  quantity: string;

  @ApiProperty({ description: '배당금 (종목 통화) = 주당 배당금 × 보유 수량' })
  amount: string;

  @ApiProperty({
    description:
      '세금 (종목 통화). 일반 계좌 매수분에만 KRW 15.4%·USD 15%, ISA·IRP·연금저축은 0. 비과세 배당(taxFree)은 0',
  })
  taxAmount: string;

  @ApiProperty({
    description:
      '배당 기준일이 관리자가 비과세(자본준비금 감액배당)로 지정한 기간에 들어가면 true. 이때 세금은 0',
  })
  taxFree: boolean;

  @ApiProperty({ description: '세후 배당금 (종목 통화) = 배당금 − 세금' })
  afterTaxAmount: string;

  @ApiProperty({ type: String, nullable: true, description: '세후 달러 배당금 (KRW 종목은 null)' })
  afterTaxUsdAmount: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '세후 원화 배당금 (USD 종목은 지급일 환율로 환산, 환율이 없으면 null)',
  })
  afterTaxKrwAmount: string | null;

  @ApiProperty({ type: String, nullable: true, description: '달러 배당금 (KRW 종목은 null)' })
  usdAmount: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '원화 배당금 (USD 종목은 지급일 환율로 환산, 환율이 없으면 null)',
  })
  krwAmount: string | null;

  @ApiProperty({ type: String, nullable: true, description: '원화 환산에 쓴 USD 환율 (KRW 종목·환율 없음은 null)' })
  exchangeRate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '환율 기준일 YYYY-MM-DD (지급일 또는 그 직전 영업일)' })
  exchangeRateDate: string | null;
}

export class DividendSummaryDto {
  @ApiProperty({ description: '한국증권(KRW) 배당금 합계 (원화)' })
  krwAmount: string;

  @ApiProperty({ description: '미국증권(USD) 배당금 합계 (달러)' })
  usdAmount: string;

  @ApiProperty({ description: '미국증권(USD) 배당금 원화 환산 합계 (환율 없는 건 제외)' })
  usdKrwAmount: string;

  @ApiProperty({ description: '총배당금 (원화) = KRW 합계 + USD 원화 환산 합계' })
  totalKrwAmount: string;

  @ApiProperty({ description: '세후 한국증권(KRW) 배당금 합계 (원화)' })
  afterTaxKrwAmount: string;

  @ApiProperty({ description: '세후 미국증권(USD) 배당금 합계 (달러)' })
  afterTaxUsdAmount: string;

  @ApiProperty({ description: '세후 미국증권(USD) 배당금 원화 환산 합계 (환율 없는 건 제외)' })
  afterTaxUsdKrwAmount: string;

  @ApiProperty({ description: '세후 총배당금 (원화)' })
  afterTaxTotalKrwAmount: string;
}

export class MonthlyDividendDto {
  @ApiProperty({ description: '지급월 YYYY-MM' })
  month: string;

  @ApiProperty({ type: DividendSummaryDto, description: '월 합계' })
  summary: DividendSummaryDto;

  @ApiProperty({ type: [DividendItemDto], description: '월 배당 내역 (지급일·종목 순)' })
  items: DividendItemDto[];
}

export class ScheduledDividendDto {
  @ApiProperty({ type: DividendSummaryDto, description: '지급 예정 배당 합계' })
  total: DividendSummaryDto;

  @ApiProperty({ type: [DividendItemDto], description: '지급 예정 배당 내역 (지급일·종목 순)' })
  items: DividendItemDto[];
}

export class DividendHistoryResponse {
  @ApiProperty({ type: String, nullable: true, description: '조회 시작일 (입력값, 없으면 null)' })
  from: string | null;

  @ApiProperty({ description: '조회 종료일 (입력값, 생략하면 오늘(Asia/Seoul) — 조회는 그대로 끝까지라 지급 예정(scheduled)은 이 날짜 이후)' })
  to: string;

  @ApiProperty({ type: DividendSummaryDto, description: '기간 총배당금 (지급분만, 지급 예정은 scheduled)' })
  total: DividendSummaryDto;

  @ApiProperty({ type: [MonthlyDividendDto], description: '월별 배당 내역 (월 오름차순, 지급일이 오늘 이전인 지급분만)' })
  months: MonthlyDividendDto[];

  @ApiProperty({
    type: ScheduledDividendDto,
    description: '지급 예정 배당 (지급일이 오늘 이후, 기간 안). total·months에는 들어가지 않음',
  })
  scheduled: ScheduledDividendDto;
}
