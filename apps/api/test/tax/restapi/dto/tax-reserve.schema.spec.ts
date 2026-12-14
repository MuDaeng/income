import { BusinessType, ExpenseMode, MonthlyExpenseKind } from '@app/common';
import {
  taxReserveQuerySchema,
  updateTaxReserveSchema,
} from '../../../../src/tax/restapi/dto/tax-reserve.schema.js';

const minimal = {
  businessType: 'VAT_INVOICE',
  monthlyAmount: '7000000',
  contractStart: '2025-01',
  occupation: 'DEVELOPER',
  businessStartYear: 2020,
  expenseMode: 'RATE',
};

describe('updateTaxReserveSchema', () => {
  it('생략한 필드는 기본값으로 채운다', () => {
    expect(updateTaxReserveSchema.parse(minimal)).toEqual({
      businessType: BusinessType.VAT_INVOICE,
      monthlyAmount: '7000000',
      contractStart: '2025-01',
      contractEnd: null,
      occupation: 'DEVELOPER',
      businessStartYear: 2020,
      previousYearRevenue: null,
      expenseMode: ExpenseMode.RATE,
      bookExpenses: '0',
      dependents: 1,
      yellowUmbrella: '0',
      otherDeductions: '0',
      startupReductionRate: 0,
      startupReductionStartYear: null,
      pensionSavings: '0',
      irpContribution: '0',
      doubleEntryBookkeeping: false,
      electronicFiling: true,
      otherTaxCredits: '0',
      previousYearTax: null,
      expenses: [],
    });
  });

  it('지출 항목을 받는다', () => {
    const parsed = updateTaxReserveSchema.parse({
      ...minimal,
      expenses: [{ name: ' 국민연금 ', kind: 'NATIONAL_PENSION', monthlyAmount: '200000' }],
    });
    expect(parsed.expenses).toEqual([
      { name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000' },
    ]);
  });

  it.each([
    ['음수 금액', { monthlyAmount: '-1' }],
    ['소수 금액', { monthlyAmount: '1.5' }],
    ['숫자가 아닌 금액', { yellowUmbrella: 'abc' }],
    ['감면율 30', { startupReductionRate: 30 }],
    ['기본공제 인원 0', { dependents: 0 }],
    ['모르는 직종', { occupation: 'PILOT' }],
    ['월 형식 오류', { contractStart: '2025-13' }],
    ['지출 금액 음수', { expenses: [{ name: 'a', kind: 'LIVING', monthlyAmount: '-1' }] }],
    ['지출 이름 빈 값', { expenses: [{ name: ' ', kind: 'LIVING', monthlyAmount: '1' }] }],
  ])('%s는 거절한다', (_, override) => {
    expect(updateTaxReserveSchema.safeParse({ ...minimal, ...override }).success).toBe(false);
  });

  it('계약 종료 월이 시작 월보다 앞이면 contractEnd 오류, 같으면 통과', () => {
    const result = updateTaxReserveSchema.safeParse({ ...minimal, contractEnd: '2024-12' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['contractEnd']);
    expect(
      updateTaxReserveSchema.safeParse({ ...minimal, contractEnd: '2025-01' }).success,
    ).toBe(true);
  });

  it('감면율 0·50·75·100은 받는다', () => {
    for (const rate of [0, 50, 75, 100]) {
      expect(
        updateTaxReserveSchema.safeParse({ ...minimal, startupReductionRate: rate }).success,
      ).toBe(true);
    }
  });
});

describe('taxReserveQuerySchema', () => {
  it('year는 숫자로 바꾸고 생략할 수 있다', () => {
    expect(taxReserveQuerySchema.parse({ year: '2025' })).toEqual({ year: 2025 });
    expect(taxReserveQuerySchema.parse({})).toEqual({});
    expect(taxReserveQuerySchema.safeParse({ year: 'abc' }).success).toBe(false);
  });
});
