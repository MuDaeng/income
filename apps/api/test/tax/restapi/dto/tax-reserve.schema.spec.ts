import { BusinessType, ExpenseMode, MonthlyExpenseKind } from '@app/common';
import {
  taxReserveQuerySchema,
  updateTaxReserveSchema,
} from '../../../../src/tax/restapi/dto/tax-reserve.schema.js';

const minimal = {
  year: 2025,
  businessType: 'VAT_INVOICE',
  occupation: 'DEVELOPER',
  businessStartYear: 2020,
  expenseMode: 'RATE',
  contracts: [{ start: '2025-01', monthlyAmount: '7000000' }],
};

/** 계약 목록만 바꾼 본문 */
const withContracts = (contracts: unknown[]) => ({ ...minimal, contracts });

describe('updateTaxReserveSchema', () => {
  it('생략한 필드는 기본값으로 채운다', () => {
    expect(updateTaxReserveSchema.parse(minimal)).toEqual({
      year: 2025,
      businessType: BusinessType.VAT_INVOICE,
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
      hometownDonation: '0',
      excludeNoBookkeepingPenalty: false,
      laborInsurance: false,
      contracts: [
        {
          start: '2025-01',
          end: null,
          monthlyAmount: '7000000',
          employmentInsurance: '0',
          industrialAccidentInsurance: '0',
        },
      ],
      expenses: [],
    });
  });

  it('otherFinancialIncome은 생략하면 기본값을 채우지 않고(저장값 유지), 주면 그대로 받는다', () => {
    expect(updateTaxReserveSchema.parse(minimal)).not.toHaveProperty('otherFinancialIncome');
    expect(
      updateTaxReserveSchema.parse({ ...minimal, otherFinancialIncome: '3000000' }).otherFinancialIncome,
    ).toBe('3000000');
    expect(updateTaxReserveSchema.safeParse({ ...minimal, otherFinancialIncome: '-1' }).success).toBe(false);
  });

  it('paidNextMonth는 생략하면 채우지 않고(저장값 유지), 주면 그대로 받는다', () => {
    expect(updateTaxReserveSchema.parse(minimal)).not.toHaveProperty('paidNextMonth');
    for (const paidNextMonth of [true, false]) {
      expect(updateTaxReserveSchema.parse({ ...minimal, paidNextMonth }).paidNextMonth).toBe(paidNextMonth);
    }
    expect(updateTaxReserveSchema.safeParse({ ...minimal, paidNextMonth: null }).success).toBe(false);
  });

  it('healthInsuranceType은 생략하면 채우지 않고(저장값 유지), 유형이나 null을 받는다', () => {
    expect(updateTaxReserveSchema.parse(minimal)).not.toHaveProperty('healthInsuranceType');
    for (const healthInsuranceType of ['REGIONAL', 'EMPLOYEE', null]) {
      expect(
        updateTaxReserveSchema.parse({ ...minimal, healthInsuranceType }).healthInsuranceType,
      ).toBe(healthInsuranceType);
    }
    expect(updateTaxReserveSchema.safeParse({ ...minimal, healthInsuranceType: 'DEPENDENT' }).success).toBe(false);
  });

  it('금액은 DECIMAL(20, 6)에 들어가는 14자리까지 받는다', () => {
    const monthlyAmount = '9'.repeat(14);
    expect(
      updateTaxReserveSchema.parse(withContracts([{ start: '2025-01', monthlyAmount }])).contracts[0].monthlyAmount,
    ).toBe(monthlyAmount);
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
    ['계약 금액 음수', withContracts([{ start: '2025-01', monthlyAmount: '-1' }])],
    ['계약 금액 15자리', withContracts([{ start: '2025-01', monthlyAmount: '9'.repeat(15) }])],
    ['계약 금액 소수', withContracts([{ start: '2025-01', monthlyAmount: '1.5' }])],
    ['숫자가 아닌 금액', { yellowUmbrella: 'abc' }],
    ['고향사랑기부 음수', { hometownDonation: '-1' }],
    ['가산세 스위치가 boolean 아님', { excludeNoBookkeepingPenalty: 'yes' }],
    ['감면율 30', { startupReductionRate: 30 }],
    ['기본공제 인원 0', { dependents: 0 }],
    ['모르는 직종', { occupation: 'PILOT' }],
    ['월 형식 오류', withContracts([{ start: '2025-13', monthlyAmount: '1' }])],
    ['계약 없음', withContracts([])],
    ['계약 21개', withContracts(Array.from({ length: 21 }, (_, i) => ({ start: `${2000 + i}-01`, end: `${2000 + i}-12`, monthlyAmount: '1' })))],
    ['contracts 생략', { ...minimal, contracts: undefined }],
    ['year 생략', { ...minimal, year: undefined }],
    ['year 문자열', { year: '2025' }],
    ['year 소수', { year: 2025.5 }],
    ['year 범위 밖', { year: 1899 }],
    ['지출 금액 음수', { expenses: [{ name: 'a', kind: 'LIVING', monthlyAmount: '-1' }] }],
    ['지출 이름 빈 값', { expenses: [{ name: ' ', kind: 'LIVING', monthlyAmount: '1' }] }],
  ])('%s는 거절한다', (_, override) => {
    expect(updateTaxReserveSchema.safeParse({ ...minimal, ...override }).success).toBe(false);
  });

  it('계약 종료 월이 시작 월보다 앞이면 그 계약의 end 오류, 같으면 통과', () => {
    const result = updateTaxReserveSchema.safeParse(
      withContracts([{ start: '2025-01', end: '2024-12', monthlyAmount: '1' }]),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['contracts', 0, 'end']);
    expect(
      updateTaxReserveSchema.safeParse(
        withContracts([{ start: '2025-01', end: '2025-01', monthlyAmount: '1' }]),
      ).success,
    ).toBe(true);
  });

  it('겹치지 않는 계약 여러 개는 받고 배열 순서를 유지한다', () => {
    const parsed = updateTaxReserveSchema.parse({
      ...withContracts([
        { start: '2026-07', end: null, monthlyAmount: '4500000' },
        { start: '2026-01', end: '2026-06', monthlyAmount: '3700000' },
      ]),
      year: 2026,
    });
    expect(parsed.contracts.map((c) => c.start)).toEqual(['2026-07', '2026-01']);
  });

  type Period = { start: string; end: string | null };
  const FIRST: Period = { start: '2026-01', end: '2026-06' };
  it.each<[string, Period, Period]>([
    ['한 달 겹침', FIRST, { start: '2026-06', end: '2026-12' }],
    ['앞 계약이 종료 미정 (= 12월까지)', { start: '2026-01', end: null }, { start: '2026-10', end: '2026-12' }],
    ['뒤 계약이 종료 미정이고 앞 계약 시작 전부터', { start: '2026-03', end: '2026-06' }, { start: '2026-01', end: null }],
  ])('계약 기간이 겹치면(%s) 뒤 계약의 start 오류', (_, first, second) => {
    const result = updateTaxReserveSchema.safeParse({
      ...withContracts([
        { ...first, monthlyAmount: '1' },
        { ...second, monthlyAmount: '1' },
      ]),
      year: 2026,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['contracts', 1, 'start']]);
  });

  it.each<[string, { start: string; end?: string | null }, 'start' | 'end']>([
    ['시작 월이 앞 연도', { start: '2024-12', end: '2025-03' }, 'start'],
    ['시작 월이 다음 연도', { start: '2026-01', end: null }, 'start'],
    ['종료 월이 다음 연도', { start: '2025-10', end: '2026-03' }, 'end'],
  ])('계약 월이 body year 밖이면(%s) 그 월에 오류', (_, contract, field) => {
    const result = updateTaxReserveSchema.safeParse(
      withContracts([
        { start: '2025-05', end: '2025-06', monthlyAmount: '1' },
        { ...contract, monthlyAmount: '1' },
      ]),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
      { path: ['contracts', 1, field], message: '2025년 안의 월이어야 합니다.' },
    ]);
  });

  it('계약 월이 body year의 1월~12월이면 받고, end null(그해 12월까지)도 받는다', () => {
    const parsed = updateTaxReserveSchema.parse(
      withContracts([
        { start: '2025-01', end: '2025-12', monthlyAmount: '1' },
      ]),
    );
    expect(parsed.contracts[0]).toMatchObject({ start: '2025-01', end: '2025-12', monthlyAmount: '1' });
    expect(
      updateTaxReserveSchema.safeParse(withContracts([{ start: '2025-12', end: null, monthlyAmount: '1' }]))
        .success,
    ).toBe(true);
  });

  it('특수고용 고용·산재보험: 설정 laborInsurance와 계약별 월 보험료를 받는다', () => {
    const parsed = updateTaxReserveSchema.parse({
      ...withContracts([
        { start: '2025-01', monthlyAmount: '7000000', employmentInsurance: '56000', industrialAccidentInsurance: '0' },
      ]),
      laborInsurance: true,
    });
    expect(parsed.laborInsurance).toBe(true);
    expect(parsed.contracts[0]).toMatchObject({ employmentInsurance: '56000', industrialAccidentInsurance: '0' });
  });

  it.each([
    ['고용보험료 음수', 'employmentInsurance', '-1'],
    ['고용보험료 소수', 'employmentInsurance', '1.5'],
    ['산재보험료 음수', 'industrialAccidentInsurance', '-1'],
    ['산재보험료 소수', 'industrialAccidentInsurance', '0.1'],
    ['산재보험료 숫자 아님', 'industrialAccidentInsurance', 'abc'],
  ])('%s는 그 계약 필드에 오류', (_, field, value) => {
    const result = updateTaxReserveSchema.safeParse(
      withContracts([
        { start: '2025-01', end: '2025-06', monthlyAmount: '1' },
        { start: '2025-07', monthlyAmount: '1', [field]: value },
      ]),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['contracts', 1, field]]);
  });

  it('laborInsurance가 boolean이 아니면 거절한다', () => {
    expect(updateTaxReserveSchema.safeParse({ ...minimal, laborInsurance: 'yes' }).success).toBe(false);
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
