import { z } from 'zod';
import {
  BusinessType,
  ExpenseMode,
  HealthInsuranceType,
  isYearMonth,
  MonthlyExpenseKind,
  YEAR_MONTH,
} from '@app/common';
import { OCCUPATION_CODES } from '../../tax-tables.js';

/** 원 단위 0 이상 정수 문자열 (최대 14자리: decimalColumn DECIMAL(20, 6)의 정수 자릿수) */
const wonAmount = z
  .string()
  .regex(/^\d{1,14}$/, '0 이상 정수 문자열이어야 합니다. (예: "7000000")');

/** 'YYYY-MM' */
const yearMonth = z.string().regex(YEAR_MONTH, 'YYYY-MM 형식이어야 합니다.');

const year = z.number().int().min(1900).max(2999);

/** 청년창업중소기업 세액감면율 (%) */
export const STARTUP_REDUCTION_RATES = [0, 50, 75, 100];

/** GET /tax-reserve 쿼리. year 생략 = 올해 (한국 시간) */
export const taxReserveQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2999).optional(),
});

/** 월 지출 항목 이름 최대 길이 (MonthlyExpenseItem.name 컬럼 길이) */
export const EXPENSE_ITEM_NAME_MAX_LENGTH = 50;

export const monthlyExpenseSchema = z.object({
  name: z.string().trim().min(1).max(EXPENSE_ITEM_NAME_MAX_LENGTH),
  kind: z.enum(MonthlyExpenseKind),
  monthlyAmount: wonAmount,
});

/** 형식이 맞고 end가 없거나 start 이후인 계약 기간인지 ('YYYY-MM'은 문자열 비교가 순서와 같다) */
const isValidPeriod = (start: unknown, end: unknown): boolean =>
  isYearMonth(start) && (end === null || (isYearMonth(end) && end >= start));

/** 두 계약 기간이 한 달이라도 겹치는지 (end null = 끝 없음) */
const overlaps = (
  a: { start: string; end: string | null },
  b: { start: string; end: string | null },
): boolean =>
  (b.end === null || a.start <= b.end) && (a.end === null || b.start <= a.end);

export const contractSchema = z
  .object({
    start: yearMonth,
    end: yearMonth.nullable().default(null),
    monthlyAmount: wonAmount,
    /** 노무제공자 본인 부담 고용보험료 (월, 원) */
    employmentInsurance: wonAmount.default('0'),
    /** 노무제공자 본인 부담 산재보험료 (월, 원) */
    industrialAccidentInsurance: wonAmount.default('0'),
  })
  // 형식이 틀린 값은 필드 검증이 잡으므로 건너뛴다
  .refine(
    ({ start, end }) =>
      end === null || !isYearMonth(start) || !isYearMonth(end) || end >= start,
    {
      message: '계약 종료 월은 시작 월과 같거나 이후여야 합니다.',
      path: ['end'],
    },
  );

/** 계약 목록 1~20개. 기간이 앞 계약과 겹치는 계약은 그 계약의 start에 오류 */
const contractsSchema = z
  .array(contractSchema)
  .min(1)
  .max(20)
  .superRefine((contracts, ctx) => {
    contracts.forEach((contract, index) => {
      if (!isValidPeriod(contract.start, contract.end)) {
        return;
      }
      const overlapped = contracts
        .slice(0, index)
        .some(
          (earlier) =>
            isValidPeriod(earlier.start, earlier.end) &&
            overlaps(earlier, contract),
        );
      if (overlapped) {
        ctx.addIssue({
          code: 'custom',
          message: '다른 계약과 기간이 겹칩니다.',
          path: [index, 'start'],
        });
      }
    });
  });

/** 'YYYY-MM'이 year 안의 월인지 (형식이 틀린 값은 필드 검증이 잡으므로 통과) */
const isMonthOfYear = (month: string, year: number): boolean =>
  !isYearMonth(month) || month.startsWith(`${year}-`);

/** PUT /tax-reserve 본문의 필드 (연도와 계약 월의 관계는 updateTaxReserveSchema가 검사) */
const updateTaxReserveFields = z.object({
  year,
  businessType: z.enum(BusinessType),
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
  hometownDonation: wonAmount.default('0'),
  excludeNoBookkeepingPenalty: z.boolean().default(false),
  laborInsurance: z.boolean().default(false),
  /** 대금을 일한 다음 달에 받는지. 생략하면 저장된 값을 유지한다 */
  paidNextMonth: z.boolean().optional(),
  /** 앱에 없는 이자·배당의 연 합계 (세전). 생략하면 저장된 값을 유지한다 */
  otherFinancialIncome: wonAmount.optional(),
  /** 건강보험 가입 유형. null = 선택 안 함. 생략하면 저장된 값을 유지한다 */
  healthInsuranceType: z.enum(HealthInsuranceType).nullable().optional(),
  contracts: contractsSchema,
  expenses: z.array(monthlyExpenseSchema).max(100).default([]),
});

/**
 * PUT /tax-reserve 본문: 귀속연도 + 그 연도 설정 필드 전체 + 그 연도 계약 목록 + 그 연도 월 지출 목록
 * (목록은 통째로 교체, 배열 순서 = sortOrder). 기본값이 있는 필드는 생략할 수 있다.
 * 계약의 start·end(있으면)는 year 안의 월이어야 한다 (end null = 그해 12월까지)
 */
export const updateTaxReserveSchema = updateTaxReserveFields.superRefine(
  ({ year, contracts }, ctx) => {
    contracts.forEach((contract, index) => {
      for (const field of ['start', 'end'] as const) {
        const month = contract[field];
        if (month !== null && !isMonthOfYear(month, year)) {
          ctx.addIssue({
            code: 'custom',
            message: `${year}년 안의 월이어야 합니다.`,
            path: ['contracts', index, field],
          });
        }
      }
    });
  },
);

export type TaxReserveQuery = z.infer<typeof taxReserveQuerySchema>;
export type UpdateTaxReserveRequest = z.infer<typeof updateTaxReserveSchema>;
