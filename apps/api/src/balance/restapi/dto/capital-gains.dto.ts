import { ApiProperty } from '@nestjs/swagger';

class CapitalGainsSummaryDto {
  @ApiProperty({ description: '양도가액 (원, 결제일 환율, 정수 버림). 매도가나 환율을 몰라 뺀 매도는 들어가지 않음' })
  saleAmount: string;

  @ApiProperty({ description: '취득가액 (원, 계좌별 선입선출, 매수 결제일 환율, 정수 버림)' })
  acquisitionAmount: string;

  @ApiProperty({ description: '양도차익 = 양도가액 − 취득가액 (원, 손실이면 음수)' })
  gain: string;

  @ApiProperty({ description: '그해 결제된 매도 행 수 (추정·누락 포함, 출고 제외)' })
  saleCount: number;

  @ApiProperty({ description: '그중 매도가를 매도일 종가로 추정한 매도 행 수' })
  estimatedSaleCount: number;

  @ApiProperty({ description: '그중 매도가나 환율을 몰라 금액에서 뺀 매도 행 수' })
  missingSaleCount: number;
}

export class CapitalGainsItemDto extends CapitalGainsSummaryDto {
  @ApiProperty({ description: '종목 id (ISIN)' })
  securityId: string;

  @ApiProperty({ description: '종목 심볼' })
  symbol: string;

  @ApiProperty({ description: '종목명' })
  name: string;
}

export class CapitalGainsTotalDto extends CapitalGainsSummaryDto {
  @ApiProperty({ description: '기본공제 (원, 양도차익과 250만원 중 작은 값, 손실이면 0)' })
  deduction: string;

  @ApiProperty({ description: '과세표준 = 양도차익 − 기본공제 (원, 0 이상)' })
  taxBase: string;

  @ApiProperty({ description: '추정 세액 = 과세표준 × 22% (양도소득세 20% + 지방소득세 2%, 원 미만 버림)' })
  estimatedTax: string;
}

export class CapitalGainsResponse {
  @ApiProperty({ description: '귀속 연도 (결제일 기준)' })
  year: number;

  @ApiProperty({ type: [CapitalGainsItemDto], description: '그해 판 종목 (ISIN 순)' })
  items: CapitalGainsItemDto[];

  @ApiProperty({ type: CapitalGainsTotalDto })
  total: CapitalGainsTotalDto;
}
