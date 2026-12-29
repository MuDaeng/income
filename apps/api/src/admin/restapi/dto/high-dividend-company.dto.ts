import { ApiProperty } from '@nestjs/swagger';

export class HighDividendCompanyItemDto {
  @ApiProperty({ description: '종목 id (ISIN)' })
  securityId: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '종목명 (종목 마스터에 없으면 null)',
  })
  name: string | null;

  @ApiProperty({ type: String, nullable: true, description: '종목 코드 (종목 마스터에 없으면 null)' })
  symbol: string | null;

  @ApiProperty({ description: '배당 지급연도 (2026~2029)' })
  year: number;

  @ApiProperty({ type: String, nullable: true, description: '메모' })
  memo: string | null;

  @ApiProperty({ description: '생성 시각' })
  createdAt: Date;

  @ApiProperty({ description: '수정 시각' })
  updatedAt: Date;
}
