import { BusinessType, ExpenseMode } from '@app/common';
import {
  calculateFinancialIncomeTax,
  type FinancialIncomeInput,
  FinancialIncomeTaxMethod,
} from '../../src/tax/financial-income-tax.js';
import {
  calculateTaxReserve,
  type TaxReserveSettingInput,
} from '../../src/tax/tax-reserve-calculator.js';

const REVENUE = 120_000_000;

/** 수입 1억 2,000만, 장부 경비로 사업소득금액을 맞춘 2026년 설정. 소득공제 150만, 세액공제 9만(표준 7만 + 전자신고 2만) */
const taxOf = (
  incomeAmount: number,
  { domesticAmount = '0', foreignAmount = '0' }: Partial<FinancialIncomeInput>,
  overrides: Partial<TaxReserveSettingInput> = {},
  remainingMonths = 10,
) => {
  const setting: TaxReserveSettingInput = {
    businessType: BusinessType.VAT_INVOICE,
    occupation: 'DEVELOPER',
    businessStartYear: 2020,
    previousYearRevenue: null,
    expenseMode: ExpenseMode.BOOK,
    bookExpenses: String(REVENUE - incomeAmount),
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
    ...overrides,
  };
  const contract = {
    start: '2026-01',
    end: null,
    monthlyAmount: String(REVENUE / 12),
    employmentInsurance: '0',
    industrialAccidentInsurance: '0',
  };
  const reserve = calculateTaxReserve(2026, setting, [contract], []);
  if (!reserve) {
    throw new Error('result is null');
  }
  expect(reserve.incomeAmount).toBe(String(incomeAmount));
  return calculateFinancialIncomeTax(
    2026,
    setting,
    reserve,
    { domesticAmount, foreignAmount },
    remainingMonths,
  );
};

/** 과세표준 6,000만 → 산출세액 6,000만 × 24% − 576만 = 864만, 결정세액 855만 */
const HIGH_INCOME = 61_500_000;

describe('calculateFinancialIncomeTax', () => {
  it.each(['0', '19999999', '20000000'])('금융소득 %s원(2,000만 원 이하)이면 추가 세금 0, 계산 근거 null', (domesticAmount) => {
    expect(taxOf(HIGH_INCOME, { domesticAmount })).toEqual({
      incomeTax: '0',
      localTax: '0',
      totalAmount: '0',
      reserveAmount: '0',
      remainingMonths: 10,
      monthlyReserve: '0',
      calculation: null,
    });
  });

  it('2,000만 원에서 1원 넘으면 계산하지만 추가 세금은 1원 미만이라 0', () => {
    const tax = taxOf(HIGH_INCOME, { domesticAmount: '20000001' });

    expect(tax.totalAmount).toBe('0');
    // (가) 60,000,001 × 24% − 576만 + 280만, (나) 864만 + 20,000,001 × 14%: 둘 다 원 미만 버림
    expect(tax.calculation).toMatchObject({
      excessAmount: '1',
      comprehensiveTax: '11440000',
      separateTax: '11440000',
      method: FinancialIncomeTaxMethod.SEPARATE,
    });
  });

  it('(가)가 큰 경우: 초과분에 사업소득의 세율이 붙어 14%와의 차이만큼 더 낸다', () => {
    const tax = taxOf(HIGH_INCOME, { domesticAmount: '30000000' });

    expect(tax).toEqual({
      // 초과 1,000만 × (24% − 14%)
      incomeTax: '1000000',
      localTax: '100000',
      totalAmount: '1100000',
      reserveAmount: '1100000',
      remainingMonths: 10,
      monthlyReserve: '110000',
      calculation: {
        excessAmount: '10000000',
        comprehensiveTaxBase: '70000000',
        // 7,000만 × 24% − 576만 + 2,000만 × 14%
        comprehensiveTax: '13840000',
        // 864만 + 3,000만 × 14%
        separateTax: '12840000',
        method: FinancialIncomeTaxMethod.COMPREHENSIVE,
        calculatedTax: '13840000',
        startupReduction: '0',
        appliedTaxCredits: '90000',
        foreignTaxPaid: '0',
        foreignTaxCreditLimit: '0',
        foreignTaxCredit: '0',
        noBookkeepingPenalty: '0',
        determinedTax: '13750000',
        baseDeterminedTax: '8550000',
        domesticWithheldTax: '4200000',
      },
    });
  });

  it('금융소득 2억이면 초과분이 높은 세율 구간까지 올라간다', () => {
    const tax = taxOf(HIGH_INCOME, { domesticAmount: '200000000' });

    // (가) (6,000만 + 1억 8,000만) × 38% − 1,994만 + 280만 = 7,406만
    expect(tax.calculation?.calculatedTax).toBe('74060000');
    // 7,406만 − 9만 − 855만 − 2억 × 14%
    expect(tax.incomeTax).toBe('37420000');
    expect(tax.totalAmount).toBe('41162000');
  });

  it('(나)가 큰 경우: 사업소득이 0이고 전부 국내 금융소득이면 원천징수로 끝난다', () => {
    const tax = taxOf(0, { domesticAmount: '30000000' });

    expect(tax.totalAmount).toBe('0');
    expect(tax.calculation).toMatchObject({
      // 사업소득에서 못 쓴 소득공제 150만은 초과분에서 뺀다: 1,000만 − 150만
      comprehensiveTaxBase: '8500000',
      // 850만 × 6% + 280만
      comprehensiveTax: '3310000',
      separateTax: '4200000',
      method: FinancialIncomeTaxMethod.SEPARATE,
      // 14%로 계산한 세액에서는 세액공제를 하지 않는다
      appliedTaxCredits: '0',
      determinedTax: '4200000',
    });
  });

  it('사업소득이 0이어도 금융소득이 크면 (가)로 추가 세금이 나오고, 못 쓰던 세액공제를 쓴다', () => {
    const tax = taxOf(0, { domesticAmount: '200000000' });

    // (1억 8,000만 − 150만) × 38% − 1,994만 + 280만 = 5,069만
    expect(tax.calculation?.calculatedTax).toBe('50690000');
    expect(tax.calculation?.appliedTaxCredits).toBe('90000');
    // 5,069만 − 9만 − 0 − 2,800만
    expect(tax.incomeTax).toBe('22600000');
  });

  it('노란우산공제는 사업소득금액에서만 빼고 금융소득에서는 빼지 않는다', () => {
    const tax = taxOf(3_000_000, { domesticAmount: '40000000' }, { yellowUmbrella: '6000000' });

    // max(0, 300만 − 600만) + 2,000만 − 150만
    expect(tax.calculation?.comprehensiveTaxBase).toBe('18500000');
  });

  describe('해외 배당', () => {
    it('전부 해외 배당이고 한도가 넉넉하면 현지 세액 15%를 모두 공제한다', () => {
      const tax = taxOf(HIGH_INCOME, { foreignAmount: '30000000' });

      expect(tax.calculation).toMatchObject({
        foreignTaxPaid: '4500000',
        // 1,384만 × 3,000만 ÷ (6,150만 + 3,000만)
        foreignTaxCreditLimit: '4537704',
        foreignTaxCredit: '4500000',
        domesticWithheldTax: '0',
      });
      // 1,384만 − 9만 − 450만 − 855만
      expect(tax.incomeTax).toBe('700000');
    });

    it('국내와 섞이면 국내분은 원천징수 14%, 해외분은 외국납부세액공제로 뺀다', () => {
      const tax = taxOf(HIGH_INCOME, { domesticAmount: '20000000', foreignAmount: '10000000' });

      expect(tax.calculation).toMatchObject({
        foreignTaxPaid: '1500000',
        // 1,384만 × 1,000만 ÷ 9,150만
        foreignTaxCreditLimit: '1512568',
        foreignTaxCredit: '1500000',
        domesticWithheldTax: '2800000',
      });
      // 1,384만 − 9만 − 150만 − 855만 − 280만
      expect(tax.incomeTax).toBe('900000');
    });

    it('평균 세율이 15%보다 낮으면 한도까지만 공제되어 (나)여도 추가 세금이 생긴다', () => {
      const tax = taxOf(10_000_000, { foreignAmount: '30000000' });

      expect(tax.calculation).toMatchObject({
        method: FinancialIncomeTaxMethod.SEPARATE,
        // 850만 × 6% + 420만
        calculatedTax: '4710000',
        foreignTaxPaid: '4500000',
        // 471만 × 3,000만 ÷ 4,000만
        foreignTaxCreditLimit: '3532500',
        foreignTaxCredit: '3532500',
      });
      // 471만 − 9만 − 353만 2,500 − (51만 − 9만)
      expect(tax.incomeTax).toBe('667500');
      expect(tax.localTax).toBe('66750');
    });
  });

  it('연금계좌 공제율은 금융소득을 합친 종합소득금액으로 다시 정한다 (4,000만 → 7,000만: 15% → 12%)', () => {
    const tax = taxOf(40_000_000, { domesticAmount: '30000000' }, { pensionSavings: '6000000' });

    // 600만 × 12% + 9만
    expect(tax.calculation?.appliedTaxCredits).toBe('810000');
    // 초과 1,000만 × (15% − 14%) + 연금계좌 공제 감소 600만 × 3%
    expect(tax.incomeTax).toBe('280000');
  });

  it('청년창업 감면액은 그대로 빼고, 남은 산출세액에서 세액공제를 한다', () => {
    const tax = taxOf(
      HIGH_INCOME,
      { domesticAmount: '30000000' },
      { startupReductionRate: 100, startupReductionStartYear: 2025 },
    );

    // 1,384만 − 864만 − 9만 − 0 − 420만
    expect(tax.incomeTax).toBe('910000');
  });

  it('사업소득 세금이 환급 예상이면 환급액으로 먼저 내므로 더 모을 금액이 줄어든다', () => {
    const tax = taxOf(
      10_000_000,
      { foreignAmount: '30000000' },
      { businessType: BusinessType.FREELANCER },
    );

    // 환급 예상 = 원천징수 396만 − (42만 + 4만 2,000) = 349만 8,000 > 추가 세금
    expect(tax.totalAmount).toBe('734250');
    expect(tax.reserveAmount).toBe('0');
    expect(tax.monthlyReserve).toBe('0');
  });

  it('월 금액은 남은 달로 나눠 올림하고, 남은 달이 없으면 null', () => {
    const high = { domesticAmount: '30000000' };

    expect(taxOf(HIGH_INCOME, high, {}, 1).monthlyReserve).toBe('1100000');
    // 110만 ÷ 7 = 157,142.8…
    expect(taxOf(HIGH_INCOME, high, {}, 7).monthlyReserve).toBe('157143');
    expect(taxOf(HIGH_INCOME, high, {}, 0).monthlyReserve).toBeNull();
    expect(taxOf(HIGH_INCOME, {}, {}, 0).monthlyReserve).toBeNull();
  });
});
