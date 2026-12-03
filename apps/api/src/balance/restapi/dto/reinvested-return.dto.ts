import { ApiProperty } from '@nestjs/swagger';
import type { ReinvestedReturn } from '../../return-rate.js';

/**
 * 배당 전액 재투자 기준 수익 (reinvested=true일 때, 원화 정수).
 * 재투자한 배당은 이미 매입금액과 평가금액에 들어 있으므로 원금에서 빼고, 총액에 배당을 더하지 않는다
 */
export class ReinvestedReturnDto implements ReinvestedReturn {
  @ApiProperty({ description: '순투입 원금 = 기준금액(매입금액) − 재투자한 세후 배당금' })
  principalAmount: string;

  @ApiProperty({ description: '재투자한 것으로 본 세후 배당금 (기간에 받은 세후 배당금 전액)' })
  reinvestedDividendAmount: string;

  @ApiProperty({ description: '평가금액 = 재투자 기준 총자산 (배당을 따로 더하지 않음)' })
  evaluationAmount: string;

  @ApiProperty({ description: '수익금 = 평가금액 − 순투입 원금 (세후 수익금과 같음)' })
  profit: string;

  @ApiProperty({ type: String, nullable: true, description: '순투입 원금 대비 수익률(%), 원금이 0 이하면 null' })
  returnRate: string | null;
}
