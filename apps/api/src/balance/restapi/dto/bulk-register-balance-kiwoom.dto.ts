import { ApiProperty } from '@nestjs/swagger';
import {
  BulkRegisterBalanceResultDto,
  TrgetterBulkRegisterBalanceDto,
} from './bulk-register-balance.dto.js';
import {
  KIWOOM_MARKETS,
  KIWOOM_SIDES,
  type KiwoomMarket,
  type KiwoomSide,
} from './bulk-register-balance-kiwoom.schema.js';

/**
 * 키움증권 매매 거래내역 한 건 (trgetter `GET /tr/kiwoom`의 transactionList 원소). 수량·금액은 부호 없는 decimal 문자열.
 * 요청 검증은 `kiwoomTransactionSchema`가 한다.
 */
export class KiwoomTransaction {
  @ApiProperty({ enum: KIWOOM_MARKETS, description: '국내·미국 구분' })
  market: KiwoomMarket;

  @ApiProperty({
    description: '키움 원장의 거래일자 YYYY-MM-DD (국내 매매는 결제일). 미국 매수일·매도일과 구매 환율 날짜로 쓴다',
  })
  tradeDate: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description: '체결일 YYYY-MM-DD (국내만). 있으면 매수일·매도일과 구매 환율 날짜로 tradeDate 대신 쓴다',
  })
  executionDate?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: '거래번호' })
  tradeNo?: string | null;

  @ApiProperty({
    enum: KIWOOM_SIDES,
    required: false,
    nullable: true,
    description: '매매 구분 (그 외는 키움 적요명 그대로)',
  })
  side?: KiwoomSide | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: '종목 코드 (국내 6자리 / 미국 티커)' })
  symbol?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: 'ISIN. 종목은 이것으로 찾는다' })
  isinCode?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: '수량' })
  quantity?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true, description: '단가' })
  price?: string | null;
}

/** 키움증권 매매 거래내역으로 잔고 일괄 등록 요청 (계좌 하나) */
export class BulkRegisterBalanceKiwoomDto extends TrgetterBulkRegisterBalanceDto {
  @ApiProperty({ type: [KiwoomTransaction], description: '그 계좌의 매매 거래내역 전체' })
  transactionList: KiwoomTransaction[];
}

/** 건너뛴 거래 한 건 */
export class KiwoomSkippedTransactionDto {
  @ApiProperty({ type: String, nullable: true, description: '매매 구분' })
  side: string | null;

  @ApiProperty({ type: String, nullable: true, description: '종목 코드' })
  symbol: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'ISIN' })
  isinCode: string | null;

  @ApiProperty({ description: '거래일 YYYY-MM-DD (체결일, 없으면 거래일자)' })
  tradeDate: string;

  @ApiProperty({ type: String, nullable: true, description: '거래번호' })
  tradeNo: string | null;

  @ApiProperty({ description: '건너뛴 이유 (매매 구분 없음 / 종목을 찾을 수 없음 / 수량 또는 단가 없음)' })
  reason: string;
}

/** 키움증권 매매 거래내역 일괄 등록 결과 */
export class BulkRegisterBalanceKiwoomResponse extends BulkRegisterBalanceResultDto {
  @ApiProperty({ type: [KiwoomSkippedTransactionDto], description: '건너뛴 거래' })
  skipped: KiwoomSkippedTransactionDto[];
}
