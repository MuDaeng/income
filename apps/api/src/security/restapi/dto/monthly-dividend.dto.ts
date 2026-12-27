import { ApiProperty } from '@nestjs/swagger';
import { DailyPriceSecurityDto } from './daily-price.dto.js';

/** 금액은 decimal 문자열. KRW는 정수, USD는 소수 6자리로 버림 */
export class MonthlyDividendDto {
  @ApiProperty({ description: '지급월 YYYY-MM' })
  month: string;

  @ApiProperty({ description: '그 달 지급된 1주당 현금배당금 합계 (지급 당시 주식 수 기준, 분할 미반영)' })
  amount: string;

  @ApiProperty({
    description:
      'amount를 오늘 주식 수 기준으로 환산한 값. 분할 전후 달을 비교할 때 쓴다. 분할이 없으면 amount와 같고, KRW도 분할로 소수가 생기면 6자리까지',
  })
  adjustedAmount: string;

  @ApiProperty({ description: '그 달 배당 지급 횟수' })
  count: number;
}

export class MonthlyDividendResponse {
  @ApiProperty({ type: DailyPriceSecurityDto })
  security: DailyPriceSecurityDto;

  @ApiProperty({ type: [MonthlyDividendDto], description: '월별 배당금 (월 오름차순)' })
  months: MonthlyDividendDto[];
}
