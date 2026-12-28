import { ApiProperty } from '@nestjs/swagger';
import { StockSplitSource } from '@app/common';

export class StockSplitItemDto {
  @ApiProperty({ description: '종목 id (ISIN)' })
  securityId: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '종목명 (종목 마스터에 없으면 null)',
  })
  name: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '종목 심볼 (국내 6자리 코드, 미국 티커. 종목 마스터에 없으면 null)',
  })
  symbol: string | null;

  @ApiProperty({
    description: '적용일 (YYYY-MM-DD). 이 날부터 분할 후 가격·주식 수, 미국은 미국 날짜',
  })
  effectiveDate: string;

  @ApiProperty({ description: "분할 전 주식 수 (decimal 문자열, 예: '1')" })
  ratioFrom: string;

  @ApiProperty({ description: "분할 후 주식 수 (decimal 문자열, 예: '10')" })
  ratioTo: string;

  @ApiProperty({
    enum: StockSplitSource,
    description: '출처. KIS·MASSIVE는 자동 수집, MANUAL은 관리자 등록 (MANUAL만 삭제할 수 있음)',
  })
  source: StockSplitSource;

  @ApiProperty({ description: '생성 시각' })
  createdAt: Date;

  @ApiProperty({ description: '수정 시각' })
  updatedAt: Date;
}
