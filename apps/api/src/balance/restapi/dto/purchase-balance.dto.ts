import { ApiProperty } from '@nestjs/swagger';
import { SaleKind } from '@app/common';

/**
 * 매수분(매수일별 잔고) 하나. 등록·매도·환율 수정·계좌 이동 응답.
 * 수량·가격·환율은 저장된 decimal 문자열 그대로 (소수 6자리)
 */
export class PurchaseBalanceResponse {
  @ApiProperty({ description: '사용자 id' })
  userId: number;

  @ApiProperty({ description: '계좌 id' })
  accountId: number;

  @ApiProperty({ description: '종목 id (ISIN)' })
  securityId: string;

  @ApiProperty({ description: '매수일 YYYY-MM-DD' })
  purchaseDate: string;

  @ApiProperty({ description: '같은 사용자·종목·매수일 안의 순번 (매도·수정·삭제 시 사용)' })
  sequence: number;

  @ApiProperty({ description: '수량 (decimal 문자열)' })
  amount: string;

  @ApiProperty({ description: '매수 가격 (종목 통화, decimal 문자열)' })
  price: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '매도일 YYYY-MM-DD (보유 중이면 null)',
  })
  saleDate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '저장된 구매 환율 (1 USD당 원화). KRW 종목이거나 저장하지 않았으면 null',
  })
  exchangeRate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '저장된 매도가 (종목 통화, 매도일 기준 1주당). 보유 중이거나 저장하지 않았으면(조회 시 추정) null',
  })
  salePrice: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '저장된 매도 환율 (1 USD당 원화). KRW 종목이거나 저장하지 않았으면 null',
  })
  saleExchangeRate: string | null;

  @ApiProperty({ enum: SaleKind, enumName: 'SaleKind', nullable: true, description: '매도 종류: TRADE 매매, TRANSFER_OUT 출고. 보유 중이면 null' })
  saleKind: SaleKind | null;

  @ApiProperty({ description: '생성 시각' })
  createdAt: Date;

  @ApiProperty({ description: '수정 시각' })
  updatedAt: Date;
}
