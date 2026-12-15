import { z } from 'zod';
import {
  DATE_RANGE_ERROR,
  isIsoDate,
  isOrderedDateRange,
  MonthlyExpenseKind,
} from '@app/common';

/** 한 번에 등록할 수 있는 최대 거래 수 */
export const MAX_IMPORT_TRANSACTIONS = 3_000;

/** KST 거래 일시 'YYYY-MM-DDTHH:mm:ss' (오프셋·소수 초 없음) */
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

const year = z.coerce.number().int().min(1900).max(2999);

/** KST 거래 일시 'YYYY-MM-DDTHH:mm:ss' */
const occurredAt = z.iso
  .datetime({ local: true, precision: 0 })
  .regex(LOCAL_DATE_TIME, 'YYYY-MM-DDTHH:mm:ss 형식이어야 합니다.');

export const expenseTransactionInputSchema = z.object({
  /** KST 거래 일시 'YYYY-MM-DDTHH:mm:ss' */
  occurredAt,
  /** 대분류 */
  category: z.string().trim().min(1).max(50),
  /** 소분류. 빈 문자열·null = 없음 (null로 저장) */
  subcategory: z
    .string()
    .trim()
    .max(50)
    .nullable()
    .transform((value) => (value ? value : null)),
  /** 내용 (가맹점·적요) */
  content: z.string().trim().max(200),
  /** 원 정수 문자열 (최대 14자리: decimalColumn DECIMAL(20, 6)의 정수 자릿수). 지출 양수, 환불 음수, 0 불가 */
  amount: z
    .string()
    .regex(
      /^-?[1-9]\d{0,13}$/,
      '0이 아닌 정수 문자열이어야 합니다. (예: "4500", 환불 "-4500")',
    ),
  /** 결제수단 */
  paymentMethod: z.string().trim().max(100),
  kind: z.enum(MonthlyExpenseKind),
});

/**
 * POST /expense-transactions/import 본문. 사용자의 from~to(양 끝 포함, KST 날짜) 거래를 transactions로 통째 교체한다.
 * 거래 날짜가 기간 밖이면 그 거래의 occurredAt에 오류
 */
export const importExpenseTransactionsSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    transactions: z
      .array(expenseTransactionInputSchema)
      .max(MAX_IMPORT_TRANSACTIONS),
  })
  .refine(isOrderedDateRange, DATE_RANGE_ERROR)
  .superRefine(({ from, to, transactions }, ctx) => {
    if (!isIsoDate(from) || !isIsoDate(to)) {
      return;
    }
    transactions.forEach((transaction, index) => {
      const date = transaction.occurredAt.slice(0, 10);
      if (date < from || date > to) {
        ctx.addIssue({
          code: 'custom',
          message: '거래 날짜가 from~to 기간 밖입니다.',
          path: ['transactions', index, 'occurredAt'],
        });
      }
    });
  });

/** GET /expense-transactions 쿼리. month(1~12)·kind 생략 = 그 연도 전체·모든 종류 */
export const expenseTransactionListQuerySchema = z.object({
  year,
  month: z.coerce.number().int().min(1).max(12).optional(),
  kind: z.enum(MonthlyExpenseKind).optional(),
});

/** GET /expense-transactions/summary 쿼리 */
export const expenseSummaryQuerySchema = z.object({ year });

/** PATCH /expense-transactions 본문: 거래 키(occurredAt, sequence)와 새 종류 */
export const updateExpenseTransactionSchema = z.object({
  occurredAt,
  /** 같은 거래 일시 안의 순번 */
  sequence: z.number().int().positive(),
  kind: z.enum(MonthlyExpenseKind),
});

/** DELETE /expense-transactions 쿼리: 거래 키. sequence는 쿼리 문자열이라 숫자로 변환 */
export const deleteExpenseTransactionSchema = z.object({
  occurredAt,
  sequence: z.coerce.number().int().positive(),
});

export type ExpenseTransactionInput = z.infer<
  typeof expenseTransactionInputSchema
>;
export type ImportExpenseTransactionsRequest = z.infer<
  typeof importExpenseTransactionsSchema
>;
export type ExpenseTransactionListQuery = z.infer<
  typeof expenseTransactionListQuerySchema
>;
export type ExpenseSummaryQuery = z.infer<typeof expenseSummaryQuerySchema>;
export type UpdateExpenseTransactionRequest = z.infer<
  typeof updateExpenseTransactionSchema
>;
export type DeleteExpenseTransactionRequest = z.infer<
  typeof deleteExpenseTransactionSchema
>;
