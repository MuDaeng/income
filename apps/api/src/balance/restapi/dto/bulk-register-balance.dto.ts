import { ApiProperty } from '@nestjs/swagger';

/** 증권사 거래내역 일괄 등록 요청(Toss·KIS·키움)의 공통 필드 */
export class BulkRegisterBalanceRequestDto {
  @ApiProperty({
    required: false,
    description:
      '등록할 내 계좌 id (GET /accounts, 그 증권사 계좌). 생략하면 그 증권사의 첫 계좌, 없으면 일반 계좌를 새로 만든다. 계좌가 여럿이면 계좌마다 넘겨 따로 호출한다',
  })
  accountId?: number;
}

/** trgetter 응답의 계좌 원소를 그대로 보내는 일괄 등록 요청(KIS·키움)의 공통 필드 */
export class TrgetterBulkRegisterBalanceDto extends BulkRegisterBalanceRequestDto {
  @ApiProperty({ required: false, description: 'trgetter 응답의 계좌번호. 저장하지 않는다 (계좌는 accountId로 정함)' })
  accountNo?: string;
}

/** 증권사 거래내역 일괄 등록 결과(Toss·KIS·키움)의 공통 필드 */
export class BulkRegisterBalanceResultDto {
  @ApiProperty({ description: '등록한 계좌 id' })
  accountId: number;

  @ApiProperty({ description: '삭제한 그 계좌의 기존 매수분(매도분 포함) 행 수' })
  deletedCount: number;

  @ApiProperty({
    description: '등록한 매수 거래 수 (Toss는 BUY·남은 SECURITIES_TRANSFER_IN, 빌려주기 반환으로 전량 상쇄된 입고 제외)',
  })
  boughtCount: number;

  @ApiProperty({
    description: 'LIFO 매도 처리한 매도 거래 수 (Toss는 SELL·실제 출고(confirmedTransfersOut))',
  })
  soldCount: number;
}
