import { ApiProperty } from '@nestjs/swagger';
import { Currency } from '@app/common';

export class DailyPriceSecurityDto {
  @ApiProperty({ description: '종목 코드 (ISIN)' })
  id: string;

  @ApiProperty({ description: 'symbol (국내 6자리 코드, 미국 티커)' })
  symbol: string;

  @ApiProperty({ description: '종목명' })
  name: string;

  @ApiProperty({ enum: Currency, description: '종목 통화' })
  currency: Currency;
}

/** 가격은 decimal 문자열. KRW는 정수, USD는 소수 6자리로 버림 */
export class DailyPriceDto {
  @ApiProperty({ description: '일자 YYYY-MM-DD' })
  date: string;

  @ApiProperty({ description: '시가' })
  openingPrice: string;

  @ApiProperty({ description: '종가' })
  closingPrice: string;

  @ApiProperty({ description: '고가' })
  highestPrice: string;

  @ApiProperty({ description: '저가' })
  lowestPrice: string;
}

/** 주식 분할·병합 한 건. 옛 ratioFrom주가 새 ratioTo주가 된다 */
export class StockSplitDto {
  @ApiProperty({ description: '적용일 YYYY-MM-DD (이 날부터 분할 후 가격·주식 수, 미국은 미국 날짜)' })
  effectiveDate: string;

  @ApiProperty({ description: "분할 전 주식 수 (decimal 문자열, 예: '1')" })
  ratioFrom: string;

  @ApiProperty({ description: "분할 후 주식 수 (decimal 문자열, 예: '10')" })
  ratioTo: string;
}

export class DailyPriceResponse {
  @ApiProperty({ type: DailyPriceSecurityDto })
  security: DailyPriceSecurityDto;

  @ApiProperty({ type: String, nullable: true, description: '조회 시작일 (입력값, 없으면 null)' })
  from: string | null;

  @ApiProperty({ description: '조회 종료일 (입력값, 생략하면 오늘(Asia/Seoul))' })
  to: string;

  @ApiProperty({ type: [DailyPriceDto], description: '일별 시세 (날짜 오름차순). 분할을 반영하지 않은 그날의 실제 가격' })
  prices: DailyPriceDto[];

  @ApiProperty({
    type: [StockSplitDto],
    description:
      '오늘까지 적용된 분할 전부 (적용일 오름차순, from·to와 무관, 없으면 빈 배열). 날짜 D의 가격을 현재 기준으로 바꾸려면 effectiveDate > D인 분할마다 × ratioFrom ÷ ratioTo',
  })
  splits: StockSplitDto[];
}
