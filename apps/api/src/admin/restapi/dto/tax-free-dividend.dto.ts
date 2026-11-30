import { ApiProperty } from '@nestjs/swagger';

export class TaxFreeDividendItemDto {
  @ApiProperty({ description: '종목 id (ISIN)' })
  securityId: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '종목명 (종목 마스터에 없으면 null)',
  })
  name: string | null;

  @ApiProperty({ description: '비과세 시작 배당 기준일 (YYYY-MM-DD, 포함)' })
  from: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '비과세 마지막 배당 기준일 (YYYY-MM-DD, 포함). null이면 끝 없음',
  })
  to: string | null;

  @ApiProperty({ type: String, nullable: true, description: '메모' })
  memo: string | null;

  @ApiProperty({ description: '생성 시각' })
  createdAt: Date;

  @ApiProperty({ description: '수정 시각' })
  updatedAt: Date;
}
