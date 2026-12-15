import { ApiProperty } from '@nestjs/swagger';
import { MonthlyExpenseKind } from '@app/common';

/** 지출 거래 응답 DTO. 금액은 원 단위 정수 decimal 문자열 (지출 양수, 환불 음수) */
export class ExpenseTransactionDto {
  @ApiProperty({ description: 'KST 거래 일시 YYYY-MM-DDTHH:mm:ss' })
  occurredAt: string;

  @ApiProperty({ description: '같은 거래 일시 안의 순번 (1부터). occurredAt과 함께 거래를 가리킨다' })
  sequence: number;

  @ApiProperty({ description: '대분류' })
  category: string;

  @ApiProperty({ type: String, nullable: true, description: '소분류. null = 없음' })
  subcategory: string | null;

  @ApiProperty({ description: '내용 (가맹점·적요)' })
  content: string;

  @ApiProperty({ description: '금액 (원). 지출 양수, 환불 음수' })
  amount: string;

  @ApiProperty({ description: '결제수단' })
  paymentMethod: string;

  @ApiProperty({ enum: MonthlyExpenseKind })
  kind: MonthlyExpenseKind;
}

export class ImportExpenseTransactionsResponse {
  @ApiProperty({ description: '지운 기존 거래 수 (그 기간)' })
  deletedCount: number;

  @ApiProperty({ description: '넣은 거래 수' })
  insertedCount: number;
}

export class ExpenseMonthDto {
  @ApiProperty({ description: 'YYYY-MM' })
  month: string;

  @ApiProperty({ description: '그 달 합계 (원, 환불 차감)' })
  total: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: '종류별 합계 (원). 여섯 종류 모두 enum 순서로, 거래가 없으면 "0"',
  })
  byKind: Record<MonthlyExpenseKind, string>;
}

export class ExpenseFillItemDto {
  @ApiProperty({ description: '월 지출 항목 이름 (1~50자)' })
  name: string;

  @ApiProperty({ enum: MonthlyExpenseKind, description: 'OTHER는 오지 않는다' })
  kind: MonthlyExpenseKind;

  @ApiProperty({ description: '월평균 (원) = 그 연도 합계 ÷ monthCount, 버림. 1 이상' })
  monthlyAmount: string;
}

export class ExpenseSummaryResponse {
  @ApiProperty()
  year: number;

  @ApiProperty({ description: '그 연도에 거래가 있는 달 수 (0~12)' })
  monthCount: number;

  @ApiProperty({ type: [ExpenseMonthDto], description: '거래가 있는 달만, 월 오름차순' })
  months: ExpenseMonthDto[];

  @ApiProperty({
    type: [ExpenseFillItemDto],
    description: '세금 적립 월 지출 채우기용 항목. 종류 순서(국민연금·건강보험·공과금·고정비·생활비) 다음 금액 내림차순',
  })
  fillItems: ExpenseFillItemDto[];
}
