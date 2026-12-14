import { z } from 'zod';
import { BusinessType, ExpenseMode, MonthlyExpenseKind } from '@app/common';
import { OCCUPATION_CODES } from '../../tax-tables.js';

/** 원 단위 0 이상 정수 문자열 (최대 15자리) */
const wonAmount = z
  .string()
  .regex(/^\d{1,15}$/, '0 이상 정수 문자열이어야 합니다. (예: "7000000")');

/** 'YYYY-MM' */
const yearMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM 형식이어야 합니다.');

const year = z.number().int().min(1900).max(2999);

/** 청년창업중소기업 세액감면율 (%) */
export const STARTUP_REDUCTION_RATES = [0, 50, 75, 100];

/** GET /tax-reserve 쿼리. year 생략 = 올해 (한국 시간) */
export const taxReserveQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2999).optional(),
});

export const monthlyExpenseSchema = z.object({
  name: z.string().trim().min(1).max(50),
  kind: z.enum(MonthlyExpenseKind),
  monthlyAmount: wonAmount,
});

/**
 * PUT /tax-reserve 본문: 설정 필드 전체 + 월 지출 목록(통째로 교체, 배열 순서 = sortOrder).
 * 기본값이 있는 필드는 생략할 수 있다
 */
export const updateTaxReserveSchema = z
  .object({
    businessType: z.enum(BusinessType),
    monthlyAmount: wonAmount,
    contractStart: yearMonth,
    contractEnd: yearMonth.nullable().default(null),
    occupation: z.enum(OCCUPATION_CODES),
    businessStartYear: year,
    previousYearRevenue: wonAmount.nullable().default(null),
    expenseMode: z.enum(ExpenseMode),
    bookExpenses: wonAmount.default('0'),
    dependents: z.number().int().min(1).max(99).default(1),
    yellowUmbrella: wonAmount.default('0'),
    otherDeductions: wonAmount.default('0'),
    startupReductionRate: z
      .number()
      .int()
      .refine(
        (rate) => STARTUP_REDUCTION_RATES.includes(rate),
        '0, 50, 75, 100 중 하나여야 합니다.',
      )
      .default(0),
    startupReductionStartYear: year.nullable().default(null),
    pensionSavings: wonAmount.default('0'),
    irpContribution: wonAmount.default('0'),
    doubleEntryBookkeeping: z.boolean().default(false),
    electronicFiling: z.boolean().default(true),
    otherTaxCredits: wonAmount.default('0'),
    previousYearTax: wonAmount.nullable().default(null),
    expenses: z.array(monthlyExpenseSchema).max(100).default([]),
  })
  // 'YYYY-MM'은 문자열 비교가 순서와 같다. 형식이 틀린 값은 필드 검증이 잡으므로 건너뛴다
  .refine(
    ({ contractStart, contractEnd }) =>
      contractEnd === null ||
      !yearMonth.safeParse(contractStart).success ||
      !yearMonth.safeParse(contractEnd).success ||
      contractEnd >= contractStart,
    {
      message: '계약 종료 월은 시작 월과 같거나 이후여야 합니다.',
      path: ['contractEnd'],
    },
  );

export type TaxReserveQuery = z.infer<typeof taxReserveQuerySchema>;
export type UpdateTaxReserveRequest = z.infer<typeof updateTaxReserveSchema>;
