import { ApiProperty } from '@nestjs/swagger';
import { AccountType, SecurityCompany } from '@app/common';
import { DailyPriceSecurityDto } from '../../../security/restapi/dto/daily-price.dto.js';
import { AccountAmountDto } from './account-amount.dto.js';

/** 수량·가격은 decimal 문자열 (KRW 정수; USD 수량은 소수 6자리, 가격은 소수 2자리 버림) */
export class PurchaseHistoryItemDto {
  @ApiProperty({ description: '매수일 YYYY-MM-DD' })
  purchaseDate: string;

  @ApiProperty({ description: '같은 매수일 안의 순번 (매도 등록 시 사용)' })
  sequence: number;

  @ApiProperty({ description: '매수한 계좌 id' })
  accountId: number;

  @ApiProperty({ enum: SecurityCompany, description: '계좌의 증권사' })
  securityCompany: SecurityCompany;

  @ApiProperty({ enum: AccountType, description: '계좌 타입' })
  accountType: AccountType;

  @ApiProperty({ description: '저장된 수량 (basisDate의 주식 수 기준, 분할 미반영. KRW도 분할 뒤에 판 행은 소수 6자리일 수 있음)' })
  amount: string;

  @ApiProperty({ description: '저장된 매수 가격 (종목 통화, basisDate 기준, KRW 정수·USD 소수 2자리 버림)' })
  price: string;

  @ApiProperty({
    description: 'amount·price가 기준으로 하는 날짜 YYYY-MM-DD (보통 매수일, 분할 뒤에 판 행은 매도일)',
  })
  basisDate: string;

  @ApiProperty({
    description:
      '분할을 반영한 수량. 보유 행은 오늘 기준으로, 오늘 매도할 수 있는 수량이다. 매도 행은 매도일 기준. 분할이 없으면 amount와 같고, KRW도 분할로 소수가 생기면 6자리까지',
  })
  adjustedAmount: string;

  @ApiProperty({
    description:
      '분할을 반영한 매수 가격 (종목 통화, adjustedAmount와 같은 기준, 소수 6자리 반올림, KRW는 소수가 생길 때만 6자리). 표시용이라 원금은 이 값으로 계산하지 않는다',
  })
  adjustedPrice: string;

  @ApiProperty({ type: String, nullable: true, description: '매도일 YYYY-MM-DD (보유 중이면 null)' })
  saleDate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '구매 환율: USD 종목은 매수분에 저장된 환율, 없으면 매수일(이전 최근) USD 종가 환율. KRW 종목·환율 없음은 null',
  })
  exchangeRate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '대체로 쓴 USD 종가 환율의 기준일 YYYY-MM-DD (저장된 구매 환율이면 null)',
  })
  exchangeRateDate: string | null;
}

export class PurchaseHistoryResponse {
  @ApiProperty({ type: DailyPriceSecurityDto })
  security: DailyPriceSecurityDto;

  @ApiProperty({ description: '총 보유 수량 (매도하지 않은 매수분 합, 분할을 반영한 오늘 기준, accountId 필터를 주면 그 계좌만)' })
  amount: string;

  @ApiProperty({
    type: [AccountAmountDto],
    description: '계좌별 보유 수량 (분할을 반영한 오늘 기준, 수량 있는 계좌만, 계좌 id 순)',
  })
  accountAmounts: AccountAmountDto[];

  @ApiProperty({ type: [PurchaseHistoryItemDto], description: '매수 내역 (매수일 최신순)' })
  items: PurchaseHistoryItemDto[];
}
