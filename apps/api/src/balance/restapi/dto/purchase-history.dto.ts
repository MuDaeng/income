import { ApiProperty } from '@nestjs/swagger';
import { AccountType, SaleKind, SecurityCompany } from '@app/common';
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

  @ApiProperty({
    description:
      '저장된 매수 가격 (종목 통화, basisDate 기준, KRW 정수·USD 소수 2자리 버림). 분할이 낀 매도로 다시 저장된 행(남은 매수분 포함)은 단가에 소수가 생길 수 있어 자르지 않고 6자리까지(KRW는 소수가 있을 때만)',
  })
  price: string;

  @ApiProperty({ description: '원금 (종목 통화, KRW 정수·USD 소수 6자리 버림). 화면의 원금은 amount × price 대신 이 값을 쓴다' })
  purchaseAmount: string;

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

  @ApiProperty({ enum: SaleKind, enumName: 'SaleKind', nullable: true, description: '매도 종류: TRADE 매매, TRANSFER_OUT 출고(매매손익 없음). 보유 중이면 null' })
  saleKind: SaleKind | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '매도가 (종목 통화, 매도일 기준 1주당, KRW는 소수가 생길 때만 6자리·USD 6자리). 저장값, 없으면 매도일(이전 최근) 종가로 추정한 값. 보유 중·출고이거나 종가도 없으면 null',
  })
  salePrice: string | null;

  @ApiProperty({ description: '매도가가 매도일 종가로 추정한 값이면 true' })
  salePriceEstimated: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '매도 환율 (1 USD당 원화): 저장값, 없으면 매도일(이전 최근) USD 종가 환율. KRW 종목·보유 중·출고·환율 없음은 null',
  })
  saleExchangeRate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '대체로 쓴 매도일 USD 종가 환율의 기준일 YYYY-MM-DD (저장된 매도 환율이면 null)',
  })
  saleExchangeRateDate: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '매매손익 (종목 통화) = 매도금액 − 원금. 수수료·세금 미반영. 보유 중·출고이거나 매도가를 모르면 null',
  })
  realizedProfit: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '원화 매매손익 = 매도금액 × 매도 환율 − 원금 × 구매 환율 (환차익 포함, KRW 종목은 realizedProfit과 같음). 환율을 모르면 null',
  })
  realizedKrwProfit: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '매매손익률(%) = realizedProfit / 원금 × 100 (종목 통화 기준, 소수 2자리 버림)',
  })
  realizedReturnRate: string | null;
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
