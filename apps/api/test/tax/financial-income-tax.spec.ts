import { BusinessType, ExpenseMode } from '@app/common';
import {
  calculateFinancialIncomeTax,
  type FinancialIncomeInput,
  FinancialIncomeTaxMethod,
  HighDividendChoice,
} from '../../src/tax/financial-income-tax.js';
import {
  calculateTaxReserve,
  type TaxReserveSettingInput,
} from '../../src/tax/tax-reserve-calculator.js';
import { DEFAULT_TAX_TABLES } from '../../src/tax/tax-tables.js';

const REVENUE = 120_000_000;

/** 수입 1억 2,000만, 장부 경비로 사업소득금액을 맞춘 설정. 소득공제 150만, 세액공제 8만(표준 7만 + 전자신고 1만) */
const taxOf = (
  incomeAmount: number,
  income: Partial<FinancialIncomeInput>,
  overrides: Partial<TaxReserveSettingInput> = {},
  remainingMonths = 10,
  year = 2026,
  tables = DEFAULT_TAX_TABLES,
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
    paidNextMonth: false,
    ...overrides,
  };
  const contract = {
    start: `${year}-01`,
    end: null,
    monthlyAmount: String(REVENUE / 12),
    employmentInsurance: '0',
    industrialAccidentInsurance: '0',
  };
  const reserve = calculateTaxReserve(year, setting, [contract], []);
  if (!reserve) {
    throw new Error('result is null');
  }
  expect(reserve.incomeAmount).toBe(String(incomeAmount));
  return calculateFinancialIncomeTax(
    year,
    setting,
    reserve,
    { domesticAmount: '0', foreignAmount: '0', domesticStockAmount: '0', highDividendAmount: '0', ...income },
    remainingMonths,
    tables,
  );
};

/** 과세표준 6,000만 → 산출세액 6,000만 × 24% − 576만 = 864만, 결정세액 856만 */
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
      highDividendOption: null,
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
        excessDomesticStockAmount: '0',
        grossUpRate: '0.1',
        grossUpAmount: '0',
        comprehensiveTaxBase: '70000000',
        // 7,000만 × 24% − 576만 + 2,000만 × 14%
        comprehensiveTax: '13840000',
        // 864만 + 3,000만 × 14%
        separateTax: '12840000',
        method: FinancialIncomeTaxMethod.COMPREHENSIVE,
        calculatedTax: '13840000',
        dividendTaxCredit: '0',
        startupReduction: '0',
        appliedTaxCredits: '80000',
        foreignTaxPaid: '0',
        foreignTaxCreditLimit: '0',
        foreignTaxCredit: '0',
        noBookkeepingPenalty: '0',
        determinedTax: '13760000',
        baseDeterminedTax: '8560000',
        domesticWithheldTax: '4200000',
      },
      highDividendOption: null,
    });
  });

  it('금융소득 2억이면 초과분이 높은 세율 구간까지 올라간다', () => {
    const tax = taxOf(HIGH_INCOME, { domesticAmount: '200000000' });

    // (가) (6,000만 + 1억 8,000만) × 38% − 1,994만 + 280만 = 7,406만
    expect(tax.calculation?.calculatedTax).toBe('74060000');
    // 7,406만 − 8만 − 856만 − 2억 × 14%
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
    expect(tax.calculation?.appliedTaxCredits).toBe('80000');
    // 5,069만 − 8만 − 0 − 2,800만
    expect(tax.incomeTax).toBe('22610000');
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
      // 1,384만 − 8만 − 450만 − 856만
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
      // 1,384만 − 8만 − 150만 − 856만 − 280만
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
      // 471만 − 8만 − 353만 2,500 − (51만 − 8만)
      expect(tax.incomeTax).toBe('667500');
      expect(tax.localTax).toBe('66750');
    });
  });

  describe('배당가산과 배당세액공제', () => {
    /** 이자 1,000만 + ETF 500만 + 국내주식 3,000만, 사업소득금액 5,000만, 소득공제 500만 (규정 조사 예시) */
    const example = (year: number) =>
      taxOf(
        50_000_000,
        { domesticAmount: '45000000', domesticStockAmount: '30000000' },
        { otherDeductions: '3500000' },
        10,
        year,
      );

    it('2026년 10%: 초과분 2,500만에 가산하고 가산액만큼 모두 공제해 1,194만 원', () => {
      const tax = example(2026);

      expect(tax.calculation).toMatchObject({
        excessAmount: '25000000',
        excessDomesticStockAmount: '25000000',
        grossUpRate: '0.1',
        grossUpAmount: '2500000',
        comprehensiveTaxBase: '72500000',
        comprehensiveTax: '14440000',
        separateTax: '11790000',
        method: FinancialIncomeTaxMethod.COMPREHENSIVE,
        calculatedTax: '14440000',
        dividendTaxCredit: '2500000',
        // 1,194만 − 세액공제 8만
        determinedTax: '11860000',
      });
      // 1,186만 − (549만 − 8만) − 4,500만 × 14%
      expect(tax.incomeTax).toBe('150000');
    });

    it('2027년 11%: 공제한 세액이 (나)보다 작을 수 없어 가산액 275만 중 271만만 공제해 1,179만 원', () => {
      const tax = example(2027);

      expect(tax.calculation).toMatchObject({
        grossUpRate: '0.11',
        grossUpAmount: '2750000',
        comprehensiveTaxBase: '72750000',
        comprehensiveTax: '14500000',
        separateTax: '11790000',
        method: FinancialIncomeTaxMethod.COMPREHENSIVE,
        calculatedTax: '14500000',
        dividendTaxCredit: '2710000',
        determinedTax: '11710000',
      });
      expect(tax.incomeTax).toBe('0');
    });

    it('초과분보다 국내 개별주식 배당이 적으면 그 배당만 가산한다', () => {
      const tax = taxOf(HIGH_INCOME, { domesticAmount: '50000000', domesticStockAmount: '10000000' });

      expect(tax.calculation).toMatchObject({
        excessAmount: '30000000',
        excessDomesticStockAmount: '10000000',
        grossUpAmount: '1000000',
        // 6,000만 + 3,000만 + 100만
        comprehensiveTaxBase: '91000000',
        dividendTaxCredit: '1000000',
      });
    });

    it('2,000만 원 판정에는 가산액을 넣지 않는다', () => {
      const tax = taxOf(HIGH_INCOME, { domesticAmount: '20000000', domesticStockAmount: '20000000' });

      expect(tax).toMatchObject({ totalAmount: '0', calculation: null });
    });

    it('(나)가 산출세액이면 배당세액공제가 없다', () => {
      const tax = taxOf(0, { domesticAmount: '30000000', domesticStockAmount: '30000000' });

      expect(tax.totalAmount).toBe('0');
      expect(tax.calculation).toMatchObject({
        method: FinancialIncomeTaxMethod.SEPARATE,
        dividendTaxCredit: '0',
        appliedTaxCredits: '0',
      });
    });

    it('외국납부세액공제는 배당세액공제 뒤에 빼고, 한도의 종합소득금액에 가산액을 넣는다', () => {
      const tax = taxOf(HIGH_INCOME, {
        domesticAmount: '20000000',
        foreignAmount: '10000000',
        domesticStockAmount: '20000000',
      });

      expect(tax.calculation).toMatchObject({
        // 7,100만 × 24% − 576만 + 280만
        calculatedTax: '14080000',
        dividendTaxCredit: '1000000',
        // 1,408만 × 1,000만 ÷ (6,150만 + 3,000만 + 100만)
        foreignTaxCreditLimit: '1522162',
        foreignTaxCredit: '1500000',
        // 1,408만 − 100만 − 8만 − 150만
        determinedTax: '11500000',
      });
    });

    it('가산율을 확인하지 못한 연도(2024)는 가산하지 않는다', () => {
      const tax = taxOf(HIGH_INCOME, { domesticAmount: '30000000', domesticStockAmount: '30000000' }, {}, 0, 2024);

      expect(tax.calculation).toMatchObject({ grossUpRate: '0', grossUpAmount: '0', dividendTaxCredit: '0' });
    });
  });

  describe('고배당기업 배당 분리과세', () => {
    it('규정 조사 예시: 국내주식 3,000만을 전부 신청하면 1,239만 원으로 종합과세(1,194만)보다 45만 원 많다', () => {
      const tax = taxOf(
        50_000_000,
        { domesticAmount: '45000000', domesticStockAmount: '30000000', highDividendAmount: '30000000' },
        { otherDeductions: '3500000' },
      );

      // 신청하지 않았을 때 값은 그대로
      expect(tax.incomeTax).toBe('150000');
      expect(tax.highDividendOption).toEqual({
        // 280만 + 1,000만 × 20%
        separateTax: '4800000',
        withheldTax: '4200000',
        // 이자 1,000만 + ETF 500만 → 2,000만 이하라 원천징수로 끝
        remainingFinancialIncome: '15000000',
        incomeTax: '600000',
        localTax: '60000',
        totalAmount: '660000',
        difference: '495000',
        betterChoice: HighDividendChoice.NOT_APPLY,
      });
    });

    describe('국세청 사례1: 과세표준 7,000만, 고배당 3,000만, 일반 배당 3,000만', () => {
      const income = {
        domesticAmount: '60000000',
        domesticStockAmount: '60000000',
        highDividendAmount: '30000000',
      };
      /** 사업소득 과세표준 7,000만의 결정세액 1,104만 − 8만 + 원천징수 840만을 더하면 금융소득까지 합친 전체 세액이 된다 (세액공제 8만은 양쪽에서 상쇄) */
      const totalTax = (incomeTax: string | undefined) => Number(incomeTax) + 11_040_000 + 8_400_000;
      const withGrossUpRate = (dividendGrossUpRate: string) =>
        taxOf(71_500_000, income, {}, 10, 2026, {
          ...DEFAULT_TAX_TABLES,
          incomeTaxRules: {
            2026: { ...DEFAULT_TAX_TABLES.incomeTaxRules[2026], dividendGrossUpRate },
          },
        });

      it('보도 수치 2,586만·2,104만은 배당가산을 뺀 계산과 같다', () => {
        const tax = withGrossUpRate('0');

        expect(totalTax(tax.incomeTax)).toBe(25_860_000);
        expect(totalTax(tax.highDividendOption?.incomeTax)).toBe(21_040_000);
      });

      it('가산 10%를 넣으면 2,326만·2,028만이고 신청이 유리하다', () => {
        const tax = taxOf(71_500_000, income);

        expect(totalTax(tax.incomeTax)).toBe(23_260_000);
        expect(totalTax(tax.highDividendOption?.incomeTax)).toBe(20_280_000);
        expect(tax.highDividendOption).toMatchObject({
          remainingFinancialIncome: '30000000',
          // −298만 × 1.1
          difference: '-3278000',
          betterChoice: HighDividendChoice.APPLY,
        });
      });
    });

    it('금융소득이 2,000만 원 이하면 어느 쪽이든 14%라 같다', () => {
      const tax = taxOf(HIGH_INCOME, {
        domesticAmount: '20000000',
        domesticStockAmount: '20000000',
        highDividendAmount: '20000000',
      });

      expect(tax).toMatchObject({ totalAmount: '0', calculation: null });
      expect(tax.highDividendOption).toMatchObject({
        separateTax: '2800000',
        withheldTax: '2800000',
        remainingFinancialIncome: '0',
        totalAmount: '0',
        difference: '0',
        betterChoice: HighDividendChoice.SAME,
      });
    });

    it.each([
      ['20000000', '2800000'],
      ['300000000', '58800000'],
      ['5000000000', '1233800000'],
      ['6000000000', '1533800000'],
    ])('구간 누진세율: %s원 → %s원', (amount, separateTax) => {
      const income = { domesticAmount: amount, domesticStockAmount: amount, highDividendAmount: amount };
      expect(taxOf(HIGH_INCOME, income).highDividendOption?.separateTax).toBe(separateTax);
    });
  });

  it('연금계좌 공제율은 금융소득을 합친 종합소득금액으로 다시 정한다 (4,000만 → 7,000만: 15% → 12%)', () => {
    const tax = taxOf(40_000_000, { domesticAmount: '30000000' }, { pensionSavings: '6000000' });

    // 600만 × 12% + 8만
    expect(tax.calculation?.appliedTaxCredits).toBe('800000');
    // 초과 1,000만 × (15% − 14%) + 연금계좌 공제 감소 600만 × 3%
    expect(tax.incomeTax).toBe('280000');
  });

  it('청년창업 감면액은 그대로 빼고, 남은 산출세액에서 세액공제를 한다', () => {
    const tax = taxOf(
      HIGH_INCOME,
      { domesticAmount: '30000000' },
      { startupReductionRate: 100, startupReductionStartYear: 2025 },
    );

    // 1,384만 − 864만 − 8만 − 0 − 420만
    expect(tax.incomeTax).toBe('920000');
  });

  it('사업소득 세금이 환급 예상이면 환급액으로 먼저 내므로 더 모을 금액이 줄어든다', () => {
    const tax = taxOf(
      10_000_000,
      { foreignAmount: '30000000' },
      { businessType: BusinessType.FREELANCER },
    );

    // 환급 예상 = 원천징수 396만 − (43만 + 4만 3,000) = 348만 7,000 > 추가 세금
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
