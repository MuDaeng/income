import { BusinessType, ExpenseMode, MonthlyExpenseKind } from '@app/common';
import {
  calculateTaxReserve,
  clipToYear,
  type ContractInput,
  ExpenseMethod,
  ExpenseMethodReason,
  type TaxReserveSettingInput,
} from '../../src/tax/tax-reserve-calculator.js';
import { DEFAULT_TAX_TABLES, type TaxTables } from '../../src/tax/tax-tables.js';

/** 개발자, 월 700만 × 12개월(2025), 직전연도 수입 8,400만, 2020년 개업, 경비율 자동 */
const base: TaxReserveSettingInput = {
  businessType: BusinessType.VAT_INVOICE,
  occupation: 'DEVELOPER',
  businessStartYear: 2020,
  previousYearRevenue: '84000000',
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
  paidNextMonth: false,
};

/** 고용·산재보험료 없는 계약 */
const NO_INSURANCE = { employmentInsurance: '0', industrialAccidentInsurance: '0' };

/** 계약 하나 (2025-01부터 종료 미정, 월 700만) */
const CONTRACT: ContractInput = { start: '2025-01', end: null, monthlyAmount: '7000000', ...NO_INSURANCE };

/** monthlyAmount를 주면 그 금액의 계약 하나, contracts를 주면 그 목록 */
type Overrides = Partial<TaxReserveSettingInput> & {
  monthlyAmount?: string;
  contracts?: ContractInput[];
};

const calc = (
  { monthlyAmount, contracts, ...overrides }: Overrides = {},
  expenses: { kind: MonthlyExpenseKind; monthlyAmount: string }[] = [],
  year = 2025,
) => {
  const result = calculateTaxReserve(
    year,
    { ...base, ...overrides },
    contracts ?? [{ ...CONTRACT, monthlyAmount: monthlyAmount ?? CONTRACT.monthlyAmount }],
    expenses,
  );
  if (!result) {
    throw new Error('result is null');
  }
  return result;
};

describe('calculateTaxReserve', () => {
  describe('경비율 판정과 소득금액', () => {
    it('VAT_INVOICE(722000), 직전연도 8,400만 → 기준경비율, min(75.3%, 24.8% × 2.8)로 소득금액, 무기장가산세 포함', () => {
      const result = calc();

      expect(result).toMatchObject({
        months: 12,
        revenue: '84000000',
        industryCode: '722000',
        expenseMethod: ExpenseMethod.STANDARD,
        expenseMethodReason: ExpenseMethodReason.PREV_REVENUE_ABOVE,
        simpleRate: '0.752',
        excessRate: null,
        standardRate: '0.247',
        multiplier: '2.8',
        // 84,000,000 × 0.248 × 2.8 = 84,000,000 × 0.6944
        incomeAmount: '58329600',
        necessaryExpenses: '25670400',
        basicDeduction: '1500000',
        totalDeductions: '1500000',
        taxBase: '56829600',
        taxRate: '0.24',
        progressiveDeduction: '5760000',
        calculatedTax: '7879104',
        standardCredit: '70000',
        electronicFilingCredit: '10000',
        totalTaxCredits: '80000',
        appliedTaxCredits: '80000',
        noBookkeepingPenalty: '1575820',
        determinedTax: '9374924',
        localTax: '937492',
        withheldTax: '0',
        withheldLocalTax: '0',
        interimPrepayment: '0',
        mayPayment: '9374924',
        mayLocalPayment: '937492',
        reserveTotal: '10312416',
        // 10,312,416 / 84,000,000 (소수 6자리 버림)
        reserveRate: '0.122766',
        monthlyExpenses: '0',
        periods: [
          {
            start: '2025-01',
            end: '2025-12',
            months: 12,
            monthlyAmount: '7000000',
            monthlyLaborInsurance: '0',
            monthlyDeposit: '7700000',
            monthlyReserve: '859368',
            monthlyVat: '700000',
            monthlyRemaining: '6140632',
          },
        ],
      });
    });

    it('같은 조건 FREELANCER(940909) → 940909 경비율, 복식부기의무자(직전 ≥ 7,500만) 배율 3.4, 3.3% 원천징수', () => {
      const result = calc({ businessType: BusinessType.FREELANCER });

      expect(result).toMatchObject({
        industryCode: '940909',
        expenseMethod: ExpenseMethod.STANDARD,
        simpleRate: '0.641',
        excessRate: '0.497',
        standardRate: '0.174',
        // 복식부기의무자는 기준경비율의 2분의 1
        appliedStandardRate: '0.087',
        multiplier: '3.4',
        // min(84,000,000 × (1 − 0.087), 84,000,000 × 0.359 × 3.4)
        incomeAmount: '76692000',
        taxBase: '75192000',
        calculatedTax: '12286080',
        noBookkeepingPenalty: '2457216',
        determinedTax: '14663296',
        localTax: '1466329',
        withheldTax: '2520000',
        withheldLocalTax: '252000',
        mayPayment: '12143296',
        mayLocalPayment: '1214329',
        reserveTotal: '13357625',
      });
      expect(result.periods).toEqual([
        {
          start: '2025-01',
          end: '2025-12',
          months: 12,
          monthlyAmount: '7000000',
          monthlyLaborInsurance: '0',
          monthlyDeposit: '6769000',
          monthlyReserve: '1113136',
          monthlyVat: '0',
          monthlyRemaining: '5655864',
        },
      ]);
    });

    it('개업 연도 → 단순경비율, 인적용역은 4,000만 초과분에 초과율, 무기장가산세 없음', () => {
      const result = calc({
        businessType: BusinessType.FREELANCER,
        monthlyAmount: '5000000',
        businessStartYear: 2025,
        previousYearRevenue: null,
      });

      expect(result).toMatchObject({
        revenue: '60000000',
        expenseMethod: ExpenseMethod.SIMPLE,
        expenseMethodReason: ExpenseMethodReason.NEW_BUSINESS,
        multiplier: null,
        // 40,000,000 × 0.641 + 20,000,000 × 0.497
        necessaryExpenses: '35580000',
        incomeAmount: '24420000',
        taxBase: '22920000',
        calculatedTax: '2178000',
        noBookkeepingPenalty: '0',
        determinedTax: '2098000',
        localTax: '209800',
        withheldTax: '1800000',
        withheldLocalTax: '180000',
        mayPayment: '298000',
        mayLocalPayment: '29800',
        reserveTotal: '327800',
      });
      expect(result.periods[0].monthlyReserve).toBe('27317');
    });

    it('초과율이 없는 업종(722000)은 단순경비율을 전액에 적용', () => {
      const result = calc({
        monthlyAmount: '5000000',
        businessStartYear: 2025,
      });

      expect(result.expenseMethod).toBe(ExpenseMethod.SIMPLE);
      expect(result.necessaryExpenses).toBe('45120000');
      expect(result.incomeAmount).toBe('14880000');
    });

    it('직전연도 수입 < 3,600만 → 단순경비율', () => {
      const result = calc({ previousYearRevenue: '30000000' });

      expect(result.expenseMethod).toBe(ExpenseMethod.SIMPLE);
      expect(result.expenseMethodReason).toBe(ExpenseMethodReason.PREV_REVENUE_BELOW);
      expect(result.incomeAmount).toBe('20832000');
      expect(result.noBookkeepingPenalty).toBe('0');
    });

    it('무기장가산세 제외 스위치를 켜면 가산세 0, 끄면 그대로', () => {
      const on = calc({ excludeNoBookkeepingPenalty: true });
      expect(on.noBookkeepingPenalty).toBe('0');
      // 9,374,924 − 1,575,820
      expect(on.determinedTax).toBe('7799104');

      expect(calc({ excludeNoBookkeepingPenalty: false }).noBookkeepingPenalty).toBe('1575820');
    });

    it('직전연도 수입 미입력이고 신규도 아니면 기준경비율, 무기장가산세 포함', () => {
      const result = calc({ previousYearRevenue: null });

      expect(result.expenseMethod).toBe(ExpenseMethod.STANDARD);
      expect(result.expenseMethodReason).toBe(ExpenseMethodReason.PREV_REVENUE_MISSING);
      expect(result.multiplier).toBe('2.8');
      expect(result.noBookkeepingPenalty).toBe('1575820');
    });

    it('직전연도 수입이 복식부기의무 기준 이상이면 기준경비율의 절반과 배율 3.4 (상한 비교의 단순경비율은 그대로)', () => {
      const result = calc({ previousYearRevenue: '200000000' });

      expect(result.multiplier).toBe('3.4');
      expect(result.appliedStandardRate).toBe('0.1235');
      // min(84,000,000 × (1 − 0.1235) = 73,626,000, 84,000,000 × 0.248 × 3.4)
      expect(result.incomeAmount).toBe('70828800');
    });

    it('직전연도 수입이 복식부기의무 기준 바로 아래면 기준경비율 전부, 기준과 같으면 절반', () => {
      const rateOf = (previousYearRevenue: string) =>
        calc({ previousYearRevenue }).appliedStandardRate;

      expect(rateOf('149999999')).toBe('0.247');
      expect(rateOf('150000000')).toBe('0.1235');
    });

    it('장부와 단순경비율이면 appliedStandardRate는 null', () => {
      expect(calc({ expenseMode: ExpenseMode.BOOK }).appliedStandardRate).toBeNull();
      expect(
        calc({ businessStartYear: 2025, previousYearRevenue: null }).appliedStandardRate,
      ).toBeNull();
    });

    it('직전연도는 단순경비율 대상이어도 해당연도 수입이 복식부기의무 기준 이상이면 기준경비율, 소규모사업자라 가산세 없음', () => {
      const result = calc({
        businessType: BusinessType.FREELANCER,
        previousYearRevenue: '30000000',
      });

      expect(result.expenseMethod).toBe(ExpenseMethod.STANDARD);
      expect(result.expenseMethodReason).toBe(ExpenseMethodReason.CURRENT_REVENUE_ABOVE);
      expect(result.multiplier).toBe('2.8');
      expect(result.noBookkeepingPenalty).toBe('0');
    });

    it('직종 표에 가짜 직종을 넣으면 계산 코드 수정 없이 그 업종 경비율로 계산', () => {
      const tables: TaxTables = {
        ...DEFAULT_TAX_TABLES,
        occupations: {
          DESIGNER: {
            label: '디자이너',
            industryCode: {
              [BusinessType.VAT_INVOICE]: '999999',
              [BusinessType.FREELANCER]: '999998',
            },
          },
        },
        industryRates: {
          2024: {
            '999999': {
              simpleRate: '0.5',
              excessRate: null,
              standardRate: '0.2',
              simpleThreshold: '36000000',
              bookkeepingThreshold: '150000000',
            },
          },
        },
      };

      const result = calculateTaxReserve(
        2025,
        { ...base, occupation: 'DESIGNER', previousYearRevenue: '10000000' },
        [CONTRACT],
        [],
        tables,
      );

      expect(result).toMatchObject({
        industryCode: '999999',
        expenseMethod: ExpenseMethod.SIMPLE,
        simpleRate: '0.5',
        incomeAmount: '42000000',
      });
    });
  });

  describe('연도별 표', () => {
    it.each([
      // [조회 연도, 세법 표 연도, 경비율 표 연도]
      [2024, 2023, 2025],
      [2025, 2025, 2025],
      [2026, 2026, 2025],
      [2027, 2027, 2025],
      [2028, 2027, 2025],
    ])('%i년은 세법 %i년, 경비율 %i년 표로 계산했다고 알려 준다', (year, taxRuleYear, expenseRateYear) => {
      const contracts = [{ ...CONTRACT, start: `${year}-01` }];
      expect(calc({ contracts }, [], year)).toMatchObject({ taxRuleYear, expenseRateYear });
    });

    it.each([
      [2026, '2520000', '252000', '6769000'],
      [2027, '1680000', '168000', '6846000'],
    ])('프리랜서 원천징수: %i년 소득세 %s, 지방소득세 %s, 월 입금액 %s', (year, withheldTax, withheldLocalTax, monthlyDeposit) => {
      const result = calc(
        { businessType: BusinessType.FREELANCER, contracts: [{ ...CONTRACT, start: `${year}-01` }] },
        [],
        year,
      );
      expect(result).toMatchObject({ withheldTax, withheldLocalTax });
      expect(result.periods[0].monthlyDeposit).toBe(monthlyDeposit);
    });
  });

  describe('다음 달 지급 (paidNextMonth)', () => {
    const freelancer = { businessType: BusinessType.FREELANCER, paidNextMonth: true };
    const contractsOf = (year: number) => [{ ...CONTRACT, start: `${year}-01` }];

    it('2026년 12월분은 2027년에 지급되어 2% + 0.2%로 떼고, 5월 납부액이 그만큼 늘어난다', () => {
      const off = calc({ ...freelancer, paidNextMonth: false, contracts: contractsOf(2026) }, [], 2026);
      const on = calc({ ...freelancer, contracts: contractsOf(2026) }, [], 2026);

      expect(off.decemberDeposit).toBeNull();
      // 700만 × 11 × 3% + 700만 × 2%, 700만 × (1 − 2.2%)
      expect(on).toMatchObject({
        withheldTax: '2450000',
        withheldLocalTax: '245000',
        decemberDeposit: '6846000',
        revenue: off.revenue,
        determinedTax: off.determinedTax,
        mayPayment: String(Number(off.mayPayment) + 70_000),
        mayLocalPayment: String(Number(off.mayLocalPayment) + 7_000),
      });
      expect(on.periods[0].monthlyDeposit).toBe(off.periods[0].monthlyDeposit);
    });

    it('12월 계약의 월 금액으로 계산하고, 입금액은 보험료를 뺀다', () => {
      const result = calc(
        {
          ...freelancer,
          laborInsurance: true,
          contracts: [
            { ...CONTRACT, start: '2026-01', end: '2026-06', monthlyAmount: '3000000' },
            { start: '2026-07', end: '2026-12', monthlyAmount: '5000000', employmentInsurance: '32000', industrialAccidentInsurance: '13200' },
          ],
        },
        [],
        2026,
      );

      // (4,800만 − 500만) × 3% + 500만 × 2%, 4,890,000 − 45,200
      expect(result).toMatchObject({ withheldTax: '1390000', withheldLocalTax: '139000', decemberDeposit: '4844800' });
    });

    it.each<[string, number, Overrides]>([
      ['다음 해 세율이 같은 연도 (2025)', 2025, freelancer],
      ['다음 해 세율이 같은 연도 (2027)', 2027, freelancer],
      ['세금계산서', 2026, { paidNextMonth: true }],
      ['12월에 계약이 없음', 2026, { ...freelancer, contracts: [{ ...CONTRACT, start: '2026-01', end: '2026-11' }] }],
    ])('%s면 결과가 꺼졌을 때와 같다 (decemberDeposit null)', (_, year, overrides) => {
      const input = { contracts: contractsOf(year), ...overrides };
      const on = calc(input, [], year);

      expect(on.decemberDeposit).toBeNull();
      expect(on).toEqual(calc({ ...input, paidNextMonth: false }, [], year));
    });
  });

  describe('세액감면', () => {
    it('청년창업감면 100% → 산출세액 전액 감면, 세액공제는 남은 세액(0)까지만', () => {
      const result = calc({ startupReductionRate: 100, startupReductionStartYear: 2023 });

      expect(result).toMatchObject({
        startupReductionApplied: true,
        startupReduction: '7879104',
        appliedTaxCredits: '0',
        determinedTax: '1575820',
      });
    });

    it('청년창업감면 50%', () => {
      const result = calc({ startupReductionRate: 50, startupReductionStartYear: 2021 });

      expect(result.startupReduction).toBe('3939552');
      expect(result.determinedTax).toBe('5435372');
    });

    it('감면 기간(시작 연도부터 5년) 밖이면 감면 없음', () => {
      const result = calc({ startupReductionRate: 100, startupReductionStartYear: 2020 });

      expect(result.startupReductionApplied).toBe(false);
      expect(result.startupReduction).toBe('0');
      expect(result.determinedTax).toBe('9374924');
    });
  });

  describe('노란우산공제 한도', () => {
    /** 수입 1억 2,000만 원에서 경비를 빼 사업소득금액을 incomeAmount로 맞춘다 */
    const limitOf = (year: number, incomeAmount: number) => {
      const result = calc(
        {
          expenseMode: ExpenseMode.BOOK,
          contracts: [{ ...CONTRACT, start: `${year}-01`, monthlyAmount: '10000000' }],
          bookExpenses: String(120_000_000 - incomeAmount),
          yellowUmbrella: '12000000',
        },
        [],
        year,
      );
      expect(result.incomeAmount).toBe(String(incomeAmount));
      expect(result.yellowUmbrellaDeduction).toBe(result.yellowUmbrellaLimit);
      return result.yellowUmbrellaLimit;
    };

    it.each([
      [40_000_000, '6000000'],
      [40_000_001, '5000000'],
      [60_000_000, '5000000'],
      [60_000_001, '4000000'],
      [100_000_000, '4000000'],
      [100_000_001, '2000000'],
    ])('2025년부터 사업소득금액 %i원이면 %s원', (incomeAmount, limit) => {
      expect(limitOf(2025, incomeAmount)).toBe(limit);
      expect(limitOf(2026, incomeAmount)).toBe(limit);
    });

    it.each([
      [40_000_000, '5000000'],
      [40_000_001, '3000000'],
      [100_000_000, '3000000'],
      [100_000_001, '2000000'],
    ])('2024년까지 사업소득금액 %i원이면 %s원', (incomeAmount, limit) => {
      expect(limitOf(2024, incomeAmount)).toBe(limit);
    });
  });

  describe('세액공제', () => {
    const book = { expenseMode: ExpenseMode.BOOK };

    it('연금저축 600만 한도·합계 900만 한도, 소득금액 4,500만 이하 15%', () => {
      const result = calc({
        ...book,
        monthlyAmount: '3000000',
        pensionSavings: '8000000',
        irpContribution: '5000000',
      });

      expect(result.incomeAmount).toBe('36000000');
      expect(result.pensionCreditRate).toBe('0.15');
      expect(result.pensionCredit).toBe('1350000');
    });

    it('소득금액 4,500만 초과면 12%', () => {
      const result = calc({
        ...book,
        monthlyAmount: '5000000',
        pensionSavings: '3000000',
        irpContribution: '2000000',
      });

      expect(result.pensionCreditRate).toBe('0.12');
      expect(result.pensionCredit).toBe('600000');
    });

    it('BOOK이고 복식부기면 기장세액공제 산출세액 20%, 한도 100만', () => {
      const result = calc({ ...book, doubleEntryBookkeeping: true });

      expect(result.calculatedTax).toBe('14040000');
      expect(result.bookkeepingCredit).toBe('1000000');
      expect(result.noBookkeepingPenalty).toBe('0');
    });

    it('경비율(RATE)이면 복식부기를 체크해도 기장세액공제 없음', () => {
      expect(calc({ doubleEntryBookkeeping: true }).bookkeepingCredit).toBe('0');
    });

    it('세액공제가 세액보다 크면 결정세액 0', () => {
      const result = calc({
        ...book,
        monthlyAmount: '1000000',
        pensionSavings: '6000000',
      });

      expect(result).toMatchObject({
        calculatedTax: '630000',
        totalTaxCredits: '980000',
        appliedTaxCredits: '630000',
        determinedTax: '0',
        localTax: '0',
        reserveTotal: '0',
        reserveRate: '0',
      });
      expect(result.periods[0].monthlyReserve).toBe('0');
    });

    it('고향사랑기부 10만 원: 100/110 = 90,909, 세액공제 합계에 들어가 지방소득세까지 합쳐 약 10만 원 줄어든다', () => {
      const result = calc({ hometownDonation: '100000' });

      expect(result.hometownDonationCredit).toBe('90909');
      expect(result.totalTaxCredits).toBe('170909');
      // 9,374,924 − 90,909, 지방소득세 937,492 → 928,401
      expect(result.determinedTax).toBe('9284015');
      expect(result.localTax).toBe('928401');
    });

    it.each([2025, 2026, 2027])('사업자의 고향사랑기부 10만 초과분은 세액공제가 아니다: 경비율(추계)이면 필요경비도 아니다 (%i년)', (year) => {
      const contracts = [{ ...CONTRACT, start: `${year}-01` }];
      const only100k = calc({ contracts, hometownDonation: '100000' }, [], year);

      expect(calc({ contracts, hometownDonation: '1100000' }, [], year)).toEqual(only100k);
      expect(only100k).toMatchObject({ hometownDonationCredit: '90909', hometownDonationExpense: '0' });
    });

    it('장부(BOOK)면 고향사랑기부 10만 초과분을 필요경비로 뺀다', () => {
      const without = calc({ ...book, hometownDonation: '100000' });
      const result = calc({ ...book, hometownDonation: '1100000' });

      expect(without).toMatchObject({ hometownDonationExpense: '0', incomeAmount: '84000000' });
      expect(result).toMatchObject({
        hometownDonationCredit: '90909',
        hometownDonationExpense: '1000000',
        necessaryExpenses: '1000000',
        incomeAmount: '83000000',
        totalTaxCredits: without.totalTaxCredits,
      });
    });

    it.each([
      [2024, '4900000'],
      [2025, '19900000'],
    ])('%i년 고향사랑기부 연 상한 초과분은 필요경비도 아니다', (year, expense) => {
      const contracts = [{ ...CONTRACT, start: `${year}-01` }];
      const result = calc({ ...book, contracts, hometownDonation: '30000000' }, [], year);

      expect(result.hometownDonationExpense).toBe(expense);
    });

    it('고향사랑기부 필요경비는 기부금을 빼기 전 소득금액까지만, 소득이 없으면 0', () => {
      const donation = { hometownDonation: '20000000', monthlyAmount: '1000000' };

      expect(calc({ ...book, ...donation, bookExpenses: '2000000' })).toMatchObject({
        hometownDonationExpense: '10000000',
        incomeAmount: '0',
        necessaryExpenses: '12000000',
        determinedTax: '0',
      });
      expect(calc({ ...book, ...donation, bookExpenses: '15000000' })).toMatchObject({
        hometownDonationExpense: '0',
        incomeAmount: '0',
      });
    });

    it('전자신고를 끄면 전자신고세액공제 0', () => {
      expect(calc({ electronicFiling: false }).electronicFilingCredit).toBe('0');
    });

    it.each([
      [2024, '20000'],
      [2025, '10000'],
      [2027, '10000'],
    ])('전자신고세액공제 %i년 귀속 %s원 (2026-02-27 이후 신고분부터 1만 원)', (year, credit) => {
      const contracts = [{ ...CONTRACT, start: `${year}-01` }];
      expect(calc({ contracts }, [], year).electronicFilingCredit).toBe(credit);
    });
  });

  describe('계약 기간·납부', () => {
    it('계약 기간 일부만 겹치는 연도는 겹치는 개월만 수입, 구간도 연도 안으로 자른다', () => {
      const contracts = [{ start: '2025-04', end: '2026-03', monthlyAmount: '7000000', ...NO_INSURANCE }];

      const in2025 = calc({ contracts }, [], 2025);
      expect(in2025.months).toBe(9);
      expect(in2025.revenue).toBe('63000000');
      expect(in2025.periods).toMatchObject([{ start: '2025-04', end: '2025-12', months: 9 }]);

      const in2026 = calc({ contracts }, [], 2026);
      expect(in2026.months).toBe(3);
      expect(in2026.periods).toMatchObject([{ start: '2026-01', end: '2026-03', months: 3 }]);

      expect(clipToYear(2025, '2025-10', null)).toEqual({ start: '2025-10', end: '2025-12', months: 3 });
      expect(clipToYear(2025, '2026-01', null)).toBeNull();
    });

    it('연도와 겹치는 계약이 하나도 없으면 null', () => {
      const contracts = [{ start: '2025-01', end: '2026-03', monthlyAmount: '7000000', ...NO_INSURANCE }];
      expect(calculateTaxReserve(2027, base, contracts, [])).toBeNull();
      expect(calculateTaxReserve(2024, base, contracts, [])).toBeNull();
      expect(calculateTaxReserve(2025, base, [], [])).toBeNull();
    });

    it('월 금액이 다른 계약 여러 개: 수입은 구간 합, 적립은 수입 비율로 나눠 구간별 월 현금흐름 (VAT_INVOICE, 2025 개업, 직전연도 미입력)', () => {
      const result = calculateTaxReserve(
        2026,
        { ...base, businessStartYear: 2025, previousYearRevenue: null },
        // 입력 순서와 상관없이 start 순
        [
          { start: '2026-07', end: '2026-12', monthlyAmount: '4500000', ...NO_INSURANCE },
          { start: '2026-01', end: '2026-06', monthlyAmount: '3700000', ...NO_INSURANCE },
          { start: '2027-01', end: null, monthlyAmount: '9000000', ...NO_INSURANCE },
        ],
        [{ kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000' }],
      );

      expect(result).toMatchObject({
        months: 12,
        // 3,700,000 × 6 + 4,500,000 × 6
        revenue: '49200000',
        expenseMethod: ExpenseMethod.STANDARD,
        expenseMethodReason: ExpenseMethodReason.PREV_REVENUE_MISSING,
        multiplier: '2.8',
        // min(49,200,000 × 0.753, 49,200,000 × 0.248 × 2.8)
        incomeAmount: '34164480',
        taxBase: '32664480',
        calculatedTax: '3639672',
        noBookkeepingPenalty: '727934',
        determinedTax: '4287606',
        localTax: '428760',
        reserveTotal: '4716366',
        reserveRate: '0.095861',
        monthlyExpenses: '2000000',
      });
      expect(result?.periods).toEqual([
        {
          start: '2026-01',
          end: '2026-06',
          months: 6,
          monthlyAmount: '3700000',
          monthlyLaborInsurance: '0',
          monthlyDeposit: '4070000',
          // ceil(3,700,000 × 4,716,366 / 49,200,000)
          monthlyReserve: '354687',
          monthlyVat: '370000',
          monthlyRemaining: '1345313',
        },
        {
          start: '2026-07',
          end: '2026-12',
          months: 6,
          monthlyAmount: '4500000',
          monthlyLaborInsurance: '0',
          monthlyDeposit: '4950000',
          // ceil(4,500,000 × 4,716,366 / 49,200,000)
          monthlyReserve: '431375',
          monthlyVat: '450000',
          monthlyRemaining: '2068625',
        },
      ]);
    });

    it('원천징수가 결정세액보다 크면 5월 납부액은 음수(환급), 적립액은 0', () => {
      const result = calc({
        businessType: BusinessType.FREELANCER,
        monthlyAmount: '1000000',
        businessStartYear: 2025,
      });

      expect(result).toMatchObject({
        incomeAmount: '4308000',
        calculatedTax: '168480',
        determinedTax: '88480',
        localTax: '8848',
        mayPayment: '-271520',
        mayLocalPayment: '-27152',
        reserveTotal: '0',
      });
      expect(result.periods[0].monthlyReserve).toBe('0');
    });

    it('전년도 결정세액이 있으면 중간예납 = 절반, 5월 납부에서 빼고 적립 총액에는 더한다', () => {
      const result = calc({ previousYearTax: '3000001' });

      expect(result.interimPrepayment).toBe('1500000');
      expect(result.mayPayment).toBe('7874924');
      expect(result.reserveTotal).toBe('10312416');
    });

    it('중간예납이 50만 원 미만이면 걷지 않아 0, 그만큼 5월 납부액에 남는다 (50만 원이면 걷는다)', () => {
      const below = calc({ previousYearTax: '999999' });
      expect(below.interimPrepayment).toBe('0');
      expect(below.mayPayment).toBe('9374924');
      expect(below.reserveTotal).toBe('10312416');

      expect(calc({ previousYearTax: '1000000' }).interimPrepayment).toBe('500000');
    });
  });

  describe('특수고용 고용·산재보험 (laborInsurance)', () => {
    /** 월 고용보험 56,000 + 산재보험 14,000 = 70,000을 떼는 계약 */
    const INSURED: ContractInput = {
      ...CONTRACT,
      employmentInsurance: '56000',
      industrialAccidentInsurance: '14000',
    };

    it('옵션이 꺼져 있으면 계약에 보험료가 있어도 결과가 지금과 같다 (구간 보험료·연액 0)', () => {
      for (const overrides of [
        {},
        { businessType: BusinessType.FREELANCER },
        { expenseMode: ExpenseMode.BOOK, bookExpenses: '10000000' },
      ]) {
        const off = calc({ ...overrides, contracts: [INSURED] });
        expect(off).toEqual(calc(overrides));
        expect(off.laborInsuranceYear).toBe('0');
        expect(off.periods[0].monthlyLaborInsurance).toBe('0');
      }
    });

    it('켜면 구간 월 입금액과 남는 돈이 보험료만큼 줄고, 경비율(RATE)이면 세금은 그대로', () => {
      const off = calc({ businessType: BusinessType.FREELANCER });
      const on = calc({ businessType: BusinessType.FREELANCER, laborInsurance: true, contracts: [INSURED] });

      expect(on.laborInsuranceYear).toBe('840000');
      expect(on.periods).toEqual([
        {
          ...off.periods[0],
          monthlyLaborInsurance: '70000',
          // 7,000,000 × 0.967 − 70,000
          monthlyDeposit: '6699000',
          monthlyRemaining: '5585864',
        },
      ]);
      const { laborInsuranceYear: _on, periods: _onPeriods, ...onTax } = on;
      const { laborInsuranceYear: _off, periods: _offPeriods, ...offTax } = off;
      expect(onTax).toEqual(offTax);
    });

    it('BOOK이면 보험료 연액이 필요경비에 들어가 소득금액과 세액이 줄어든다', () => {
      const book = { expenseMode: ExpenseMode.BOOK, bookExpenses: '10000000' };
      const off = calc(book);
      const on = calc({ ...book, laborInsurance: true, contracts: [INSURED] });

      expect(off).toMatchObject({ incomeAmount: '74000000', calculatedTax: '11640000' });
      expect(on).toMatchObject({
        laborInsuranceYear: '840000',
        // 84,000,000 − 10,000,000 − 840,000
        incomeAmount: '73160000',
        necessaryExpenses: '10840000',
        taxBase: '71660000',
        // 71,660,000 × 24% − 5,760,000
        calculatedTax: '11438400',
      });
      expect(Number(on.determinedTax)).toBeLessThan(Number(off.determinedTax));
      expect(Number(on.reserveTotal)).toBeLessThan(Number(off.reserveTotal));
      // VAT_INVOICE 7,000,000 × 1.1 − 70,000
      expect(on.periods[0]).toMatchObject({ monthlyLaborInsurance: '70000', monthlyDeposit: '7630000' });
    });

    it('구간이 여러 개면 연액 = Σ(구간 월 보험료 × 연도 안 개월 수), 구간마다 자기 계약의 보험료', () => {
      const result = calculateTaxReserve(
        2026,
        { ...base, laborInsurance: true },
        [
          { start: '2026-04', end: null, monthlyAmount: '4500000', employmentInsurance: '45000', industrialAccidentInsurance: '5000' },
          // 2026년 안으로 잘라 3개월 (2026-01~03)
          { start: '2025-11', end: '2026-03', monthlyAmount: '3700000', employmentInsurance: '30000', industrialAccidentInsurance: '10000' },
        ],
        [],
      );

      // 40,000 × 3 + 50,000 × 9
      expect(result?.laborInsuranceYear).toBe('570000');
      expect(result?.periods).toMatchObject([
        { start: '2026-01', end: '2026-03', months: 3, monthlyLaborInsurance: '40000', monthlyDeposit: '4030000' },
        { start: '2026-04', end: '2026-12', months: 9, monthlyLaborInsurance: '50000', monthlyDeposit: '4900000' },
      ]);
      // 수입은 보험료와 상관없다
      expect(result?.revenue).toBe('51600000');
    });
  });

  describe('월 지출', () => {
    const expenses = [
      { kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000' },
      { kind: MonthlyExpenseKind.HEALTH_INSURANCE, monthlyAmount: '150000' },
      { kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000' },
      { kind: MonthlyExpenseKind.LIVING, monthlyAmount: '500000' },
    ];

    it('국민연금은 소득공제, 건강보험은 BOOK 경비, 합계는 월 남는 돈에서 뺀다', () => {
      const result = calc(
        { expenseMode: ExpenseMode.BOOK, bookExpenses: '10000000' },
        expenses,
      );

      expect(result).toMatchObject({
        pensionYear: '2400000',
        healthYear: '1800000',
        pensionDeduction: '2400000',
        // 84,000,000 − 10,000,000 − 1,800,000
        incomeAmount: '72200000',
        totalDeductions: '3900000',
        taxBase: '68300000',
        calculatedTax: '10632000',
        determinedTax: '10552000',
        localTax: '1055200',
        reserveTotal: '11607200',
        monthlyExpenses: '2850000',
      });
      expect(result.periods).toMatchObject([
        {
          monthlyReserve: '967267',
          monthlyDeposit: '7700000',
          monthlyVat: '700000',
          monthlyRemaining: '3182733',
        },
      ]);
      expect(result.expensesByKind).toEqual([
        { kind: MonthlyExpenseKind.NATIONAL_PENSION, amount: '200000' },
        { kind: MonthlyExpenseKind.HEALTH_INSURANCE, amount: '150000' },
        { kind: MonthlyExpenseKind.LIVING, amount: '2500000' },
        { kind: MonthlyExpenseKind.UTILITY, amount: '0' },
        { kind: MonthlyExpenseKind.FIXED, amount: '0' },
        { kind: MonthlyExpenseKind.OTHER, amount: '0' },
      ]);
    });

    it('경비율(RATE)이면 건강보험은 경비에 들어가지 않는다', () => {
      expect(calc({}, expenses).incomeAmount).toBe('58329600');
    });
  });
});
