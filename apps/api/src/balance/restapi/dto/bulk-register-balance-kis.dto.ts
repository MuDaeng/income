import { ApiProperty } from '@nestjs/swagger';
import {
  KIS_MARKETS,
  KIS_SIDES,
  type KisMarket,
  type KisSide,
} from './bulk-register-balance-kis.schema.js';

/**
 * 한국투자증권 주문체결 한 건 (trgetter `GET /tr/kis`의 transactionList 원소). 수량·금액은 부호 없는 decimal 문자열.
 * 요청 검증은 `kisOrderExecutionSchema`가 한다.
 */
export class KisOrderExecution {
  @ApiProperty({ enum: KIS_MARKETS, description: '국내·해외 구분' })
  market: KisMarket;

  @ApiProperty({ description: '주문일 YYYY-MM-DD (해외는 현지 날짜). 매수일·매도일과 구매 환율 날짜로 쓴다' })
  orderDate: string;

  @ApiProperty({ type: String, required: false, nullable: true, description: '주문번호' })
  orderNo?: string | null;

  @ApiProperty({ enum: KIS_SIDES, description: '매매 구분' })
  side: KisSide;

  @ApiProperty({ description: "종목 코드 (국내 6자리 / 해외 티커, 클래스주는 'BRK/B')" })
  symbol: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description: '거래소 (국내 KRX·NXT, 해외 NASD·NYSE·AMEX 등). 같은 티커의 해외 종목이 여럿일 때 구분에 쓴다',
  })
  exchange?: string | null;

  @ApiProperty({ description: '거래 통화 (KRW·USD)' })
  currency: string;

  @ApiProperty({ type: String, nullable: true, description: '체결 수량' })
  executedQuantity: string | null;

  @ApiProperty({ type: String, nullable: true, description: '체결 평균가' })
  executedPrice: string | null;
}

/** 한국투자증권 주문체결내역으로 잔고 일괄 등록 요청 (계좌 하나) */
export class BulkRegisterBalanceKisDto {
  @ApiProperty({
    required: false,
    description:
      '등록할 내 한국투자증권 계좌 id (GET /accounts). 생략하면 첫 한국투자증권 계좌, 없으면 일반 계좌를 새로 만든다. 계좌가 여럿이면 계좌마다 넘겨 따로 호출한다',
  })
  accountId?: number;

  @ApiProperty({ required: false, description: 'trgetter 응답의 계좌번호. 저장하지 않는다 (계좌는 accountId로 정함)' })
  accountNo?: string;

  @ApiProperty({ type: [KisOrderExecution], description: '그 계좌의 주문체결내역 전체' })
  transactionList: KisOrderExecution[];
}

/** 건너뛴 체결 한 건 */
export class KisSkippedTransactionDto {
  @ApiProperty({ description: '매매 구분' })
  side: string;

  @ApiProperty({ description: '종목 코드' })
  symbol: string;

  @ApiProperty({ description: '주문일 YYYY-MM-DD' })
  orderDate: string;

  @ApiProperty({ type: String, nullable: true, description: '주문번호' })
  orderNo: string | null;

  @ApiProperty({ description: '건너뛴 이유 (매매 구분 없음 / 종목을 찾을 수 없음 / 수량 또는 단가 없음)' })
  reason: string;
}

/** 한국투자증권 주문체결내역 일괄 등록 결과 */
export class BulkRegisterBalanceKisResponse {
  @ApiProperty({ description: '등록한 계좌 id' })
  accountId: number;

  @ApiProperty({ description: '삭제한 그 계좌의 기존 매수분(매도분 포함) 행 수' })
  deletedCount: number;

  @ApiProperty({ description: '등록한 매수 체결 수' })
  boughtCount: number;

  @ApiProperty({ description: 'LIFO 매도 처리한 매도 체결 수' })
  soldCount: number;

  @ApiProperty({ type: [KisSkippedTransactionDto], description: '건너뛴 체결' })
  skipped: KisSkippedTransactionDto[];
}
