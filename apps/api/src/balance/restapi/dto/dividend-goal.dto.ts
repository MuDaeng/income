import { ApiProperty } from '@nestjs/swagger';

export class DividendGoalResponse {
  @ApiProperty({ type: String, nullable: true, description: '월 배당 목표액 (세후, 원 단위 정수). 목표가 없으면 null' })
  monthlyAmount: string | null;
}
