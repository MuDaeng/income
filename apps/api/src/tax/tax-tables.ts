import { BusinessType } from '@app/common';

/**
 * 세금 적립 계산에 쓰는 상수 표. 계산 코드(tax-reserve-calculator.ts)는 특정 직종·업종을 모르고 이 표만 읽는다.
 * 새 직종은 OCCUPATIONS에 한 줄, 그 업종코드의 경비율은 INDUSTRY_RATES에 한 줄 추가하면 된다.
 * 연도별 표는 해당 연도 이하 중 가장 최근 연도 값을 쓴다 (표보다 이후 연도 = 최신 표, 이전 연도 = 가장 오래된 표).
 * 출처·확인 여부는 docs/api/tax-reserve.md
 */

/** 직종 하나: 화면 라벨과 사업자 유형별 업종코드 */
export interface OccupationDefinition {
  label: string;
  industryCode: Record<BusinessType, string>;
}

/** 직종 표 (키 = TaxReserveSetting.occupation) */
export const OCCUPATIONS = {
  DEVELOPER: {
    label: '개발자',
    industryCode: {
      [BusinessType.VAT_INVOICE]: '722000',
      [BusinessType.FREELANCER]: '940909',
    },
  },
} as const satisfies Record<string, OccupationDefinition>;

export type OccupationCode = keyof typeof OCCUPATIONS;

/** 직종 코드 목록 (요청 검증·Swagger enum) */
export const OCCUPATION_CODES = Object.keys(OCCUPATIONS) as [
  OccupationCode,
  ...OccupationCode[],
];

/** 업종코드 하나의 귀속연도 경비율과 판정 기준 금액. 비율은 소수 문자열('0.752' = 75.2%) */
export interface IndustryRate {
  /** 단순경비율 (기본율) */
  simpleRate: string;
  /** 단순경비율 초과율 (수입금액 4,000만 원 초과분). 고시에 없는 업종은 null = 전액 기본율 */
  excessRate: string | null;
  /** 기준경비율 */
  standardRate: string;
  /** 단순경비율 대상 직전연도 수입금액 기준 (미만이면 대상) */
  simpleThreshold: string;
  /** 복식부기의무 수입금액 기준 (이상이면 복식부기의무자, 해당연도 수입이 이 이상이면 단순경비율 배제) */
  bookkeepingThreshold: string;
}

/** 귀속연도 → 업종코드 → 경비율 */
export const INDUSTRY_RATES: Record<number, Record<string, IndustryRate>> = {
  // 국세청 고시 제2026-14호 (2025년 귀속 경비율)
  2025: {
    // 응용 소프트웨어 개발 및 공급 (정보통신업)
    '722000': {
      simpleRate: '0.752',
      excessRate: null,
      standardRate: '0.247',
      simpleThreshold: '36000000',
      bookkeepingThreshold: '150000000',
    },
    // 인적용역 컴퓨터프로그래머 (940***는 4,000만 원 초과분에 초과율)
    '940909': {
      simpleRate: '0.641',
      excessRate: '0.497',
      standardRate: '0.174',
      simpleThreshold: '36000000',
      bookkeepingThreshold: '75000000',
    },
  },
};

/** 누진세율 구간 하나: 과세표준 upTo 이하(null = 끝 없음)면 과세표준 × rate − deduction */
export interface TaxBracket {
  upTo: string | null;
  rate: string;
  deduction: string;
}

/** 노란우산공제 소득공제 한도 구간: 사업소득금액 upTo 이하(null = 끝 없음)면 limit */
export interface YellowUmbrellaLimit {
  upTo: string | null;
  limit: string;
}

/** 고향사랑기부금 10만 원 초과분의 공제율 구간: 기부액 upTo 이하(null = 연 한도까지)인 부분에 rate */
export interface DonationCreditTier {
  upTo: string | null;
  rate: string;
}

/** 금융소득 종합과세기준금액: 이자·배당 합계가 연 2,000만 원을 넘으면 종합과세 */
export const FINANCIAL_INCOME_THRESHOLD = '20000000';

/** 국내 이자·배당 소득세 원천징수세율 (지방소득세 제외) */
export const FINANCIAL_INCOME_WITHHOLDING_RATE = '0.14';

/**
 * 고배당기업 배당 분리과세 세율 (조세특례제한법 제104조의27 제2항). 2026~2029년 지급분이 모두 같다.
 * 조문의 "280만 원 + 2,000만 원 초과분 20%" 꼴을 누진공제로 바꾼 값
 */
export const HIGH_DIVIDEND_BRACKETS: TaxBracket[] = [
  { upTo: '20000000', rate: '0.14', deduction: '0' },
  { upTo: '300000000', rate: '0.2', deduction: '1200000' },
  { upTo: '5000000000', rate: '0.25', deduction: '16200000' },
  { upTo: null, rate: '0.3', deduction: '266200000' },
];

/** 건강보험료에 넣지 않는 이자·배당의 상한 (이 금액을 넘으면 전액 반영) */
export const HEALTH_FINANCIAL_INCOME_THRESHOLD = '10000000';

/** 직장가입자의 보수 외 소득에서 빼는 연 금액 */
export const HEALTH_EMPLOYEE_DEDUCTION = '20000000';

/** 부과연도의 건강보험 요율과 월 보험료 상·하한 */
export interface HealthInsuranceRule {
  /** 건강보험료율 */
  healthRate: string;
  /** 건강보험료에 곱하는 장기요양보험료 비율 */
  longTermCareRatio: string;
  /** 소득에 매기는 월 보험료 상한 (지역가입자, 직장가입자 보수 외 소득) */
  monthlyLimit: string;
  /** 지역가입자 월 보험료 하한 */
  regionalMonthlyMinimum: string;
}

/** 부과연도 → 건강보험 요율 */
export const HEALTH_INSURANCE_RULES: Record<number, HealthInsuranceRule> = {
  2026: {
    healthRate: '0.0719',
    longTermCareRatio: '0.1314',
    monthlyLimit: '4591740',
    regionalMonthlyMinimum: '20160',
  },
  2027: {
    healthRate: '0.0719',
    longTermCareRatio: '0.139',
    monthlyLimit: '4715790',
    regionalMonthlyMinimum: '20160',
  },
};

/** 귀속연도의 종합소득세 세율·공제·한도 */
export interface IncomeTaxRule {
  brackets: TaxBracket[];
  /** 기본공제 1인당 금액 */
  basicDeductionPerPerson: string;
  yellowUmbrellaLimits: YellowUmbrellaLimit[];
  /** 연금저축 세액공제 대상 한도 */
  pensionSavingsLimit: string;
  /** 연금저축 + IRP 합계 세액공제 대상 한도 */
  pensionTotalLimit: string;
  /** 연금계좌 세액공제율 기준 종합소득금액 (이하면 highRate, 초과면 lowRate) */
  pensionCreditIncomeThreshold: string;
  pensionCreditHighRate: string;
  pensionCreditLowRate: string;
  /** 기장세액공제율과 한도 */
  bookkeepingCreditRate: string;
  bookkeepingCreditLimit: string;
  /** 표준세액공제 */
  standardCredit: string;
  /** 배당가산율 (배당 지급연도 기준). 확인하지 못한 연도는 '0' = 가산·배당세액공제 없음 */
  dividendGrossUpRate: string;
  /** 전자신고세액공제 */
  electronicFilingCredit: string;
  /** 고향사랑기부금: 이 금액까지는 100/110 공제 (지방소득세 10%와 합쳐 전액) */
  hometownDonationFullCreditUpTo: string;
  /** 고향사랑기부금 연 기부 상한 (넘는 기부액은 공제 없음) */
  hometownDonationLimit: string;
  /** 고향사랑기부금 hometownDonationFullCreditUpTo 초과분 공제율 구간 */
  hometownDonationTiers: DonationCreditTier[];
  /** 단순경비율 기본율이 적용되는 수입금액 상한 (초과분은 초과율) */
  simpleRateExcessBase: string;
  /** 기준경비율 소득금액 상한 배율 (간편장부대상자, 복식부기의무자) */
  standardMultiplier: string;
  doubleEntryStandardMultiplier: string;
  /** 무기장가산세가 붙지 않는 소규모사업자의 직전연도 수입금액 기준 (미만) */
  smallBusinessThreshold: string;
  /** 무기장가산세율 (산출세액 기준) */
  noBookkeepingPenaltyRate: string;
  /** 중간예납 소액부징수 기준: 중간예납세액이 이 금액 미만이면 걷지 않는다 (5월 확정신고에 합산) */
  interimPrepaymentMinimum: string;
  /** 청년창업 세액감면 기간 (감면 시작 연도 포함 연수) */
  startupReductionYears: number;
  /** 지방소득세율 (종합소득세의 비율) */
  localTaxRate: string;
  /** 프리랜서 원천징수 소득세율·지방소득세율 */
  withholdingRate: string;
  withholdingLocalRate: string;
  /** 부가가치세율 */
  vatRate: string;
}

/** 2023년 귀속부터의 종합소득세 누진세율 */
const BRACKETS_2023: TaxBracket[] = [
  { upTo: '14000000', rate: '0.06', deduction: '0' },
  { upTo: '50000000', rate: '0.15', deduction: '1260000' },
  { upTo: '88000000', rate: '0.24', deduction: '5760000' },
  { upTo: '150000000', rate: '0.35', deduction: '15440000' },
  { upTo: '300000000', rate: '0.38', deduction: '19940000' },
  { upTo: '500000000', rate: '0.40', deduction: '25940000' },
  { upTo: '1000000000', rate: '0.42', deduction: '35940000' },
  { upTo: null, rate: '0.45', deduction: '65940000' },
];

const RULE_2023: IncomeTaxRule = {
  brackets: BRACKETS_2023,
  basicDeductionPerPerson: '1500000',
  yellowUmbrellaLimits: [
    { upTo: '40000000', limit: '5000000' },
    { upTo: '100000000', limit: '3000000' },
    { upTo: null, limit: '2000000' },
  ],
  pensionSavingsLimit: '6000000',
  pensionTotalLimit: '9000000',
  pensionCreditIncomeThreshold: '45000000',
  pensionCreditHighRate: '0.15',
  pensionCreditLowRate: '0.12',
  bookkeepingCreditRate: '0.2',
  bookkeepingCreditLimit: '1000000',
  standardCredit: '70000',
  dividendGrossUpRate: '0',
  electronicFilingCredit: '20000',
  hometownDonationFullCreditUpTo: '100000',
  hometownDonationLimit: '5000000',
  hometownDonationTiers: [{ upTo: null, rate: '0.15' }],
  simpleRateExcessBase: '40000000',
  standardMultiplier: '2.8',
  doubleEntryStandardMultiplier: '3.4',
  smallBusinessThreshold: '48000000',
  noBookkeepingPenaltyRate: '0.2',
  interimPrepaymentMinimum: '500000',
  startupReductionYears: 5,
  localTaxRate: '0.1',
  withholdingRate: '0.03',
  withholdingLocalRate: '0.003',
  vatRate: '0.1',
};

/** 2025년부터: 노란우산공제 소득공제 한도 상향, 고향사랑기부 연 상한 2,000만 원, 전자신고세액공제 1만 원 (2026-02-27 이후 신고분) */
const RULE_2025: IncomeTaxRule = {
  ...RULE_2023,
  yellowUmbrellaLimits: [
    { upTo: '40000000', limit: '6000000' },
    { upTo: '60000000', limit: '5000000' },
    { upTo: '100000000', limit: '4000000' },
    { upTo: null, limit: '2000000' },
  ],
  hometownDonationLimit: '20000000',
  electronicFilingCredit: '10000',
  dividendGrossUpRate: '0.1',
};

/** 2026년 기부분부터 고향사랑기부금 10만 원 초과 20만 원 이하 40% (지방소득세 포함 44%) */
const RULE_2026: IncomeTaxRule = {
  ...RULE_2025,
  hometownDonationTiers: [
    { upTo: '200000', rate: '0.4' },
    { upTo: null, rate: '0.15' },
  ],
};

/** 귀속연도 → 종합소득세 규칙. 그 해 규칙을 확인했으면 앞 연도와 같은 값이어도 행을 둔다 (응답 taxRuleYear) */
export const INCOME_TAX_RULES: Record<number, IncomeTaxRule> = {
  2023: RULE_2023,
  2025: RULE_2025,
  2026: RULE_2026,
  // 2027년 지급분부터 인적용역 사업소득 원천징수 3% → 2%, 배당가산율 10% → 11%
  2027: {
    ...RULE_2026,
    withholdingRate: '0.02',
    withholdingLocalRate: '0.002',
    dividendGrossUpRate: '0.11',
  },
};

/** 계산기가 읽는 표 묶음 (테스트는 가짜 직종을 넣은 표를 주입한다) */
export interface TaxTables {
  occupations: Record<string, OccupationDefinition>;
  industryRates: Record<number, Record<string, IndustryRate>>;
  incomeTaxRules: Record<number, IncomeTaxRule>;
}

export const DEFAULT_TAX_TABLES: TaxTables = {
  occupations: OCCUPATIONS,
  industryRates: INDUSTRY_RATES,
  incomeTaxRules: INCOME_TAX_RULES,
};

/** 연도별 표에서 year에 쓰는 행의 연도: year 이하 중 가장 최근 연도, 없으면 가장 오래된 연도 */
export const tableYearFor = (table: Record<number, unknown>, year: number): number => {
  const years = Object.keys(table)
    .map(Number)
    .sort((a, b) => a - b);
  if (years.length === 0) {
    throw new Error('연도별 표가 비어 있습니다.');
  }
  return years.filter((y) => y <= year).at(-1) ?? years[0];
};

/** 연도별 표에서 year에 쓰는 값 (tableYearFor의 행) */
export const valueForYear = <T>(table: Record<number, T>, year: number): T =>
  table[tableYearFor(table, year)];
