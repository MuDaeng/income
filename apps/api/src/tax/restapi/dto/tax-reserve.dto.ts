import { ApiProperty } from '@nestjs/swagger';
import { BusinessType, ExpenseMode, HealthInsuranceType, MonthlyExpenseKind } from '@app/common';
import { ExpectedDividendBasis } from '../../financial-income.calculator.js';
import { FinancialIncomeTaxMethod, HighDividendChoice } from '../../financial-income-tax.js';
import { ExpenseMethod, ExpenseMethodReason } from '../../tax-reserve-calculator.js';
import { OCCUPATION_CODES } from '../../tax-tables.js';

/**
 * 세금 적립 응답 DTO. 금액은 원 단위 정수 decimal 문자열(버림, monthlyReserve만 올림), 비율은 소수 문자열('0.752' = 75.2%).
 * 모두 추정치 (세무 신고 아님)
 */
export class OccupationDto {
  @ApiProperty({ enum: OCCUPATION_CODES, description: '직종 코드' })
  code: string;

  @ApiProperty({ description: '직종 이름 (예: 개발자)' })
  label: string;
}

export class TaxReserveSettingDto {
  @ApiProperty({ enum: BusinessType, description: 'FREELANCER = 원천징수 프리랜서 (3.3%, 2027년 지급분부터 2.2%), VAT_INVOICE = 세금계산서 발행 일반과세자' })
  businessType: BusinessType;

  @ApiProperty({ enum: OCCUPATION_CODES, description: '직종 코드 (occupations 중 하나)' })
  occupation: string;

  @ApiProperty({ description: '개업 연도' })
  businessStartYear: number;

  @ApiProperty({ type: String, nullable: true, description: '직전연도 수입금액 (원). null = 입력 안 함' })
  previousYearRevenue: string | null;

  @ApiProperty({ enum: ExpenseMode, description: 'RATE = 직종 경비율 자동, BOOK = 장부 (실제 경비)' })
  expenseMode: ExpenseMode;

  @ApiProperty({ description: '연 실제 경비 (BOOK일 때 사용, 원)' })
  bookExpenses: string;

  @ApiProperty({ description: '기본공제 인원 (본인 포함, 1 이상)' })
  dependents: number;

  @ApiProperty({ description: '노란우산공제 연 납입액 (원)' })
  yellowUmbrella: string;

  @ApiProperty({ description: '기타 소득공제 합계 (원)' })
  otherDeductions: string;

  @ApiProperty({ enum: [0, 50, 75, 100], description: '청년창업중소기업 세액감면율 (%)' })
  startupReductionRate: number;

  @ApiProperty({ type: Number, nullable: true, description: '감면 시작 과세연도 (그 해부터 5년). null = 없음' })
  startupReductionStartYear: number | null;

  @ApiProperty({ description: '연금저축 연 납입액 (원)' })
  pensionSavings: string;

  @ApiProperty({ description: 'IRP 연 납입액 (원)' })
  irpContribution: string;

  @ApiProperty({ description: '복식부기 기장세액공제 대상 여부 (BOOK일 때만 반영)' })
  doubleEntryBookkeeping: boolean;

  @ApiProperty({ description: '전자신고세액공제 (1만 원, 2024년 귀속까지 2만 원) 여부' })
  electronicFiling: boolean;

  @ApiProperty({ description: '기타 세액공제 합계 (원)' })
  otherTaxCredits: string;

  @ApiProperty({ type: String, nullable: true, description: '전년도 종합소득세 결정세액 (원, 중간예납 추정). null = 없음' })
  previousYearTax: string | null;

  @ApiProperty({ description: '고향사랑기부금 연 기부액 (원). 10만 원까지 세액공제, 초과분은 BOOK일 때만 필요경비' })
  hometownDonation: string;

  @ApiProperty({ description: 'true면 무기장가산세를 0으로 (소규모사업자 등으로 가산세가 없다고 판단할 때)' })
  excludeNoBookkeepingPenalty: boolean;

  @ApiProperty({ description: 'true면 특수고용(노무제공자) 고용·산재보험 본인 부담분을 계약별로 월 입금액에서 빼고, BOOK이면 필요경비에 넣는다' })
  laborInsurance: boolean;

  @ApiProperty({ description: 'true면 대금을 일한 다음 달에 받는다. 12월분은 다음 해에 지급되어 다음 해 원천징수율로 뗀다 (수입은 일한 해 그대로). 기본 false' })
  paidNextMonth: boolean;

  @ApiProperty({ description: '앱에 없는 이자·배당의 연 합계 (세전, 원). 기본 0' })
  otherFinancialIncome: string;

  @ApiProperty({ enum: HealthInsuranceType, nullable: true, description: '건강보험 가입 유형. REGIONAL = 지역가입자, EMPLOYEE = 직장가입자, null = 선택 안 함 (기본)' })
  healthInsuranceType: HealthInsuranceType | null;
}

export class ContractDto {
  @ApiProperty({ description: '계약 시작 월 YYYY-MM' })
  start: string;

  @ApiProperty({ type: String, nullable: true, description: '계약 종료 월 YYYY-MM. null = 종료 미정 (그해 12월까지)' })
  end: string | null;

  @ApiProperty({ description: '월 계약금 (공급가액, 원)' })
  monthlyAmount: string;

  @ApiProperty({ description: '노무제공자 본인 부담 고용보험료 (월, 원). 설정 laborInsurance가 켜졌을 때만 계산에 쓴다' })
  employmentInsurance: string;

  @ApiProperty({ description: '노무제공자 본인 부담 산재보험료 (월, 원). 설정 laborInsurance가 켜졌을 때만 계산에 쓴다' })
  industrialAccidentInsurance: string;
}

export class TaxReservePeriodDto {
  @ApiProperty({ description: '구간 시작 월 YYYY-MM (조회 연도 안으로 자름)' })
  start: string;

  @ApiProperty({ description: '구간 종료 월 YYYY-MM (조회 연도 안으로 자름, 종료 미정이면 그해 12월)' })
  end: string;

  @ApiProperty({ description: '구간 개월 수' })
  months: number;

  @ApiProperty({ description: '월 계약금 (공급가액)' })
  monthlyAmount: string;

  @ApiProperty({ description: '월 고용·산재보험료 = 계약의 employmentInsurance + industrialAccidentInsurance (설정 laborInsurance false면 0)' })
  monthlyLaborInsurance: string;

  @ApiProperty({ description: '월 입금액 (FREELANCER 월 계약금 × 0.967, 2027년부터 × 0.978, VAT_INVOICE × 1.1) − monthlyLaborInsurance. paidNextMonth여도 그 해 세율로 계산한 값이며, 12월분 실제 입금액은 result.decemberDeposit' })
  monthlyDeposit: string;

  @ApiProperty({ description: '월 적립액 = ceil(monthlyAmount × reserveTotal / revenue)' })
  monthlyReserve: string;

  @ApiProperty({ description: '월 부가세 적립 (VAT_INVOICE 월 계약금 × 10%, FREELANCER 0)' })
  monthlyVat: string;

  @ApiProperty({ description: '월 남는 돈 = monthlyDeposit − monthlyReserve − monthlyVat − monthlyExpenses (음수 허용)' })
  monthlyRemaining: string;
}

export class ExpenseItemDto {
  @ApiProperty({ description: '항목 이름' })
  name: string;

  @ApiProperty({ enum: MonthlyExpenseKind, description: '종류. NATIONAL_PENSION은 소득공제, HEALTH_INSURANCE는 BOOK 경비에 들어간다' })
  kind: MonthlyExpenseKind;

  @ApiProperty({ description: '월 금액 (원)' })
  monthlyAmount: string;

  @ApiProperty({ description: '순서 (0부터, PUT 배열 순서)' })
  sortOrder: number;
}

export class ExpenseKindSumDto {
  @ApiProperty({ enum: MonthlyExpenseKind, description: '종류' })
  kind: MonthlyExpenseKind;

  @ApiProperty({ description: '그 종류의 월 합계 (원)' })
  amount: string;
}

export class TaxReserveResultDto {
  @ApiProperty({ description: '계산에 쓴 세법(세율·공제·원천징수) 표의 연도. 조회 연도와 다르면 그 해 규칙이 없어 가장 가까운 연도(보통 이전 연도) 규칙으로 계산한 것' })
  taxRuleYear: number;

  @ApiProperty({ description: '계산에 쓴 업종 경비율 고시의 귀속연도. 조회 연도와 다르면 그 해 고시가 없어 가장 가까운 연도(보통 이전 연도) 경비율로 계산한 것. BOOK이어도 준다' })
  expenseRateYear: number;

  @ApiProperty({ description: '계약들이 조회 연도와 겹치는 개월 수 합' })
  months: number;

  @ApiProperty({ description: '연 수입금액 = Σ(계약 월 계약금 × 겹치는 개월 수)' })
  revenue: string;

  @ApiProperty({ description: '적용 업종코드 (직종 × 사업자 유형)' })
  industryCode: string;

  @ApiProperty({ enum: ExpenseMethod, description: '경비 계산 방식' })
  expenseMethod: ExpenseMethod;

  @ApiProperty({ enum: ExpenseMethodReason, description: '경비 계산 방식을 고른 이유' })
  expenseMethodReason: ExpenseMethodReason;

  @ApiProperty({ description: '업종 단순경비율 (기본율)' })
  simpleRate: string;

  @ApiProperty({ type: String, nullable: true, description: '단순경비율 초과율 (4,000만 원 초과분). 고시에 초과율이 없는 업종은 null' })
  excessRate: string | null;

  @ApiProperty({ description: '업종 기준경비율 (고시 값)' })
  standardRate: string;

  @ApiProperty({ type: String, nullable: true, description: '계산에 쓴 기준경비율. 복식부기의무자는 standardRate의 2분의 1. STANDARD가 아니면 null' })
  appliedStandardRate: string | null;

  @ApiProperty({ type: String, nullable: true, description: '기준경비율 소득금액 상한 배율 (STANDARD일 때 2.8 또는 복식부기의무자 3.4, 그 밖에는 null)' })
  multiplier: string | null;

  @ApiProperty({ description: '단순경비율 대상 직전연도 수입 기준 (미만)' })
  simpleThreshold: string;

  @ApiProperty({ description: '복식부기의무 수입 기준 (이상)' })
  bookkeepingThreshold: string;

  @ApiProperty({ description: '필요경비 = revenue − incomeAmount' })
  necessaryExpenses: string;

  @ApiProperty({ description: '사업소득금액 (0 미만이면 0)' })
  incomeAmount: string;

  @ApiProperty({ description: '국민연금 연액 = NATIONAL_PENSION 월 합계 × 12' })
  pensionYear: string;

  @ApiProperty({ description: '건강보험 연액 = HEALTH_INSURANCE 월 합계 × 12 (BOOK 경비에 포함)' })
  healthYear: string;

  @ApiProperty({ description: '고용·산재보험 연액 = Σ(구간 monthlyLaborInsurance × 구간 개월 수). 설정 laborInsurance false면 0. BOOK 경비에 포함' })
  laborInsuranceYear: string;

  @ApiProperty({ description: '기본공제 = 150만 원 × dependents' })
  basicDeduction: string;

  @ApiProperty({ description: '연금보험료 공제 = pensionYear' })
  pensionDeduction: string;

  @ApiProperty({ description: '노란우산공제 한도 (사업소득금액 구간)' })
  yellowUmbrellaLimit: string;

  @ApiProperty({ description: '노란우산공제 = min(납입액, 한도)' })
  yellowUmbrellaDeduction: string;

  @ApiProperty({ description: '기타 소득공제' })
  otherDeductions: string;

  @ApiProperty({ description: '소득공제 합계' })
  totalDeductions: string;

  @ApiProperty({ description: '과세표준 = max(0, incomeAmount − totalDeductions)' })
  taxBase: string;

  @ApiProperty({ description: '적용 누진세율 (예: 0.24)' })
  taxRate: string;

  @ApiProperty({ description: '누진공제액' })
  progressiveDeduction: string;

  @ApiProperty({ description: '산출세액 = taxBase × taxRate − progressiveDeduction' })
  calculatedTax: string;

  @ApiProperty({ description: '청년창업감면 기간(시작 연도부터 5년)에 들어가 감면했는지' })
  startupReductionApplied: boolean;

  @ApiProperty({ description: '청년창업 세액감면액 = calculatedTax × 감면율 (기간 밖이면 0)' })
  startupReduction: string;

  @ApiProperty({ description: '연금계좌 세액공제율 (incomeAmount 4,500만 원 이하 0.15, 초과 0.12)' })
  pensionCreditRate: string;

  @ApiProperty({ description: '연금계좌 세액공제 = min(min(연금저축, 600만) + IRP, 900만) × pensionCreditRate' })
  pensionCredit: string;

  @ApiProperty({ description: '기장세액공제 = BOOK이고 복식부기면 min(calculatedTax × 20%, 100만), 아니면 0' })
  bookkeepingCredit: string;

  @ApiProperty({ description: '표준세액공제 (7만 원)' })
  standardCredit: string;

  @ApiProperty({ description: '전자신고세액공제 (1만 원, 2024년 귀속까지 2만 원, electronicFiling false면 0)' })
  electronicFilingCredit: string;

  @ApiProperty({
    description:
      '고향사랑기부금 세액공제 = min(기부액, 10만) × 100/110. 사업자는 10만 초과분을 세액공제 대신 필요경비로 뺀다 (hometownDonationExpense)',
  })
  hometownDonationCredit: string;

  @ApiProperty({
    description:
      '필요경비로 뺀 고향사랑기부금 (necessaryExpenses에 포함) = min(연 상한까지의 기부액 − 10만, 기부금을 빼기 전 소득금액). BOOK일 때만, RATE(추계)거나 기부액이 10만 이하면 0',
  })
  hometownDonationExpense: string;

  @ApiProperty({ description: '기타 세액공제' })
  otherTaxCredits: string;

  @ApiProperty({ description: '세액공제 합계 (한도 적용 전)' })
  totalTaxCredits: string;

  @ApiProperty({ description: '실제 적용한 세액공제 = min(totalTaxCredits, calculatedTax − startupReduction)' })
  appliedTaxCredits: string;

  @ApiProperty({ description: '무기장가산세 = 경비율(RATE)이고 소규모사업자가 아니면 calculatedTax × 20%, 아니면 0. 설정 excludeNoBookkeepingPenalty true면 0' })
  noBookkeepingPenalty: string;

  @ApiProperty({ description: '결정세액 = calculatedTax − startupReduction − appliedTaxCredits + noBookkeepingPenalty' })
  determinedTax: string;

  @ApiProperty({ description: '지방소득세 = determinedTax × 10%' })
  localTax: string;

  @ApiProperty({ description: '원천징수 소득세 (FREELANCER revenue × 3%, 2027년부터 2%, VAT_INVOICE 0). paidNextMonth면 12월분은 다음 해 세율' })
  withheldTax: string;

  @ApiProperty({ description: '원천징수 지방소득세 (FREELANCER revenue × 0.3%, 2027년부터 0.2%, VAT_INVOICE 0). paidNextMonth면 12월분은 다음 해 세율' })
  withheldLocalTax: string;

  @ApiProperty({ type: String, nullable: true, description: '12월분의 실제 입금액 (다음 해 1월에 받음) = 12월 월 계약금 × (1 − 다음 해 원천징수율) − monthlyLaborInsurance. paidNextMonth이고 FREELANCER이고 12월에 계약이 있고 다음 해 원천징수율이 올해와 다를 때만 값이 있고(현재 2026년만), 아니면 null' })
  decemberDeposit: string | null;

  @ApiProperty({ description: '11월 중간예납 = previousYearTax / 2. 없거나 50만 원 미만이면 0 (소액부징수, 5월에 합산 납부)' })
  interimPrepayment: string;

  @ApiProperty({ description: '5월 종합소득세 납부액 = determinedTax − withheldTax − interimPrepayment (음수 = 환급 예상)' })
  mayPayment: string;

  @ApiProperty({ description: '5월 지방소득세 납부액 = localTax − withheldLocalTax (음수 = 환급 예상)' })
  mayLocalPayment: string;

  @ApiProperty({ description: '연 적립 총액 = max(0, mayPayment + mayLocalPayment) + interimPrepayment' })
  reserveTotal: string;

  @ApiProperty({ description: '적립 비율 = reserveTotal / revenue (소수 6자리 버림, revenue 0이면 0)' })
  reserveRate: string;

  @ApiProperty({ description: '월 지출 합계' })
  monthlyExpenses: string;

  @ApiProperty({ type: [ExpenseKindSumDto], description: '종류별 월 지출 합계 (MonthlyExpenseKind 순서, 6개 모두, 없으면 0)' })
  expensesByKind: ExpenseKindSumDto[];

  @ApiProperty({ type: [TaxReservePeriodDto], description: '조회 연도 안 계약 구간별 월 현금흐름 (start 순)' })
  periods: TaxReservePeriodDto[];
}

export class FinancialIncomeDto {
  @ApiProperty({ description: '조회 연도에 지급(예정 포함)되는 과세 배당의 세전 원화 합계 (일반 계좌, 비과세 배당 제외, 환율 없는 건 제외)' })
  krwAmount: string;

  @ApiProperty({ description: '금융소득 종합과세 기준 금액 (20000000)' })
  threshold: string;

  @ApiProperty({ description: 'krwAmount > threshold' })
  exceeds: boolean;

  @ApiProperty({ description: '환율이 없어 원화 환산을 못 한 과세 배당이 있으면 true (krwAmount에 빠져 있음)' })
  missingExchangeRate: boolean;
}

export class FinancialIncomeTaxCalculationDto {
  @ApiProperty({ description: '2,000만 원 초과분 = totalAmount − threshold' })
  excessAmount: string;

  @ApiProperty({ description: '초과분에 든 국내 개별주식 배당 = min(domesticStockAmount, excessAmount). 2,000만 원은 이자·ETF·해외 배당부터 채운다' })
  excessDomesticStockAmount: string;

  @ApiProperty({ description: "배당가산율. 지급연도 2026년까지 '0.1', 2027년부터 '0.11' (2024년 귀속까지는 확인하지 못해 '0')" })
  grossUpRate: string;

  @ApiProperty({ description: '배당가산액 = excessDomesticStockAmount × grossUpRate. 2,000만 원 초과 판정에는 넣지 않는다' })
  grossUpAmount: string;

  @ApiProperty({ description: '(가) 과세표준 = 사업소득금액 + excessAmount + grossUpAmount − 소득공제 (0 미만이면 0. 노란우산공제는 사업소득금액 안에서만 공제)' })
  comprehensiveTaxBase: string;

  @ApiProperty({ description: '(가) 종합과세 세액 = comprehensiveTaxBase의 기본세율 세액 + 2,000만 원 × 14%' })
  comprehensiveTax: string;

  @ApiProperty({ description: '(나) 분리과세 세액 = result.calculatedTax + totalAmount × 14%' })
  separateTax: string;

  @ApiProperty({ enum: FinancialIncomeTaxMethod, description: '산출세액으로 쓴 쪽. COMPREHENSIVE = (가), SEPARATE = (나) (같으면 SEPARATE)' })
  method: FinancialIncomeTaxMethod;

  @ApiProperty({ description: '산출세액 = (가)와 (나) 중 큰 금액' })
  calculatedTax: string;

  @ApiProperty({ description: '적용한 배당세액공제 = min(grossUpAmount, calculatedTax − separateTax). 공제한 세액은 (나)보다 작을 수 없다' })
  dividendTaxCredit: string;

  @ApiProperty({ description: '청년창업 세액감면액 (result.startupReduction 그대로)' })
  startupReduction: string;

  @ApiProperty({ description: '적용한 세액공제 (배당세액공제·외국납부세액공제 제외). 14%로 계산한 세액에서는 공제하지 않으며, 연금계좌 공제율은 금융소득을 합친 종합소득금액으로 다시 정한다' })
  appliedTaxCredits: string;

  @ApiProperty({ description: '해외에서 원천징수된 세액 = foreignAmount × 15%' })
  foreignTaxPaid: string;

  @ApiProperty({ description: '외국납부세액공제 한도 = calculatedTax × foreignAmount ÷ (사업소득금액 + totalAmount + grossUpAmount)' })
  foreignTaxCreditLimit: string;

  @ApiProperty({ description: '적용한 외국납부세액공제 = foreignTaxPaid, foreignTaxCreditLimit, 남은 세액 중 가장 작은 금액' })
  foreignTaxCredit: string;

  @ApiProperty({ description: '무기장가산세 (result.noBookkeepingPenalty 그대로)' })
  noBookkeepingPenalty: string;

  @ApiProperty({ description: '금융소득을 합친 결정세액 = calculatedTax − dividendTaxCredit − startupReduction − appliedTaxCredits − foreignTaxCredit + noBookkeepingPenalty' })
  determinedTax: string;

  @ApiProperty({ description: '금융소득이 없을 때의 결정세액 (result.determinedTax)' })
  baseDeterminedTax: string;

  @ApiProperty({ description: '국내에서 이미 원천징수된 소득세 = (totalAmount − foreignAmount) × 14%' })
  domesticWithheldTax: string;
}

export class HighDividendOptionDto {
  @ApiProperty({ description: '고배당기업 배당 전부(highDividendAmount)의 분리과세 산출세액. 2,000만 원까지 14%, 3억까지 20%, 50억까지 25%, 초과 30% 구간 누진' })
  separateTax: string;

  @ApiProperty({ description: '고배당기업 배당에서 이미 원천징수된 소득세 = highDividendAmount × 14%' })
  withheldTax: string;

  @ApiProperty({ description: '신청하고 남은 금융소득 = totalAmount(금융소득 합계) − highDividendAmount. 이 금액으로 2,000만 원 초과를 다시 판정한다' })
  remainingFinancialIncome: string;

  @ApiProperty({ description: '신청했을 때의 추가 소득세 = max(0, 남은 금융소득의 추가 소득세 + separateTax − withheldTax)' })
  incomeTax: string;

  @ApiProperty({ description: '신청했을 때의 추가 지방소득세 = incomeTax × 10%' })
  localTax: string;

  @ApiProperty({ description: '신청했을 때의 추가 세금 = incomeTax + localTax' })
  totalAmount: string;

  @ApiProperty({ description: 'totalAmount − 신청하지 않았을 때의 추가 세금(additionalTax.totalAmount). 음수면 신청이 유리' })
  difference: string;

  @ApiProperty({ enum: HighDividendChoice, description: 'APPLY = 전부 신청이 유리, NOT_APPLY = 신청하지 않는 쪽이 유리, SAME = 같음' })
  betterChoice: HighDividendChoice;
}

export class FinancialIncomeTaxDto {
  @ApiProperty({ description: '추가 소득세 = max(0, determinedTax − baseDeterminedTax − domesticWithheldTax). 금융소득이 2,000만 원 이하면 0' })
  incomeTax: string;

  @ApiProperty({ description: '추가 지방소득세 = incomeTax × 10%' })
  localTax: string;

  @ApiProperty({ description: '추가 세금 = incomeTax + localTax. result의 적립액에는 들어 있지 않다' })
  totalAmount: string;

  @ApiProperty({ description: '추가로 모을 금액. 사업소득 세금이 환급 예상이면 totalAmount에서 환급 예상액을 뺀 금액 (0 이상), 아니면 totalAmount와 같다' })
  reserveAmount: string;

  @ApiProperty({ description: '올해면 이번 달을 포함해 12월까지 남은 개월 수, 지난 연도 0, 내년 이후 12' })
  remainingMonths: number;

  @ApiProperty({ type: String, nullable: true, description: '남은 달마다 더 모을 금액 = ceil(reserveAmount ÷ remainingMonths). 지난 연도는 null' })
  monthlyReserve: string | null;

  @ApiProperty({ type: FinancialIncomeTaxCalculationDto, nullable: true, description: '계산 근거. 금융소득이 2,000만 원 이하면 null' })
  calculation: FinancialIncomeTaxCalculationDto | null;

  @ApiProperty({ type: HighDividendOptionDto, nullable: true, description: '고배당기업 배당 전부를 분리과세로 신청했을 때의 추가 세금과 비교. 고배당기업 배당이 없으면 null. 나머지 필드(적립 안내 포함)는 신청하지 않았을 때 값' })
  highDividendOption: HighDividendOptionDto | null;
}

export class HealthInsuranceIncreaseDto {
  @ApiProperty({ enum: HealthInsuranceType, description: '계산한 가입 유형 (setting.healthInsuranceType)' })
  type: HealthInsuranceType;

  @ApiProperty({ description: '금융소득을 보험료에 반영하는 기준 금액 (10000000)' })
  threshold: string;

  @ApiProperty({ description: '금융소득 합계(totalAmount) > threshold. false면 늘어나는 보험료는 모두 0' })
  exceedsThreshold: boolean;

  @ApiProperty({ description: '보험료에 반영한 금융소득. exceedsThreshold면 totalAmount 전액, 아니면 0' })
  countedFinancialIncome: string;

  @ApiProperty({ description: '늘어나는 1년 건강보험료 (추정)' })
  healthInsurance: string;

  @ApiProperty({ description: '늘어나는 1년 장기요양보험료 (추정)' })
  longTermCare: string;

  @ApiProperty({ description: '늘어나는 1년 보험료 합계 = healthInsurance + longTermCare. 적립액에는 들어 있지 않다' })
  totalAmount: string;

  @ApiProperty({ description: '계산에 쓴 요율의 연도. 조회 연도 + 1과 다르면 그 해 요율이 없어 가장 가까운 연도(보통 최근 연도) 요율을 쓴 것' })
  rateYear: number;

  @ApiProperty({ description: '건강보험료율 (예: 0.0719)' })
  healthRate: string;

  @ApiProperty({ description: '건강보험료 대비 장기요양보험료 비율 (예: 0.139)' })
  longTermCareRatio: string;

  @ApiProperty({ description: '보험료에 반영되는 첫 달 YYYY-MM (다음 해 11월)' })
  appliedFrom: string;

  @ApiProperty({ description: '보험료에 반영되는 마지막 달 YYYY-MM (그다음 해 10월)' })
  appliedTo: string;
}

export class FinancialIncomeForecastDto {
  @ApiProperty({ description: '조회 연도에 오늘까지 지급된 과세 배당 (일반 계좌, 비과세 배당 제외, 세전 원화)' })
  receivedAmount: string;

  @ApiProperty({ description: '내일부터 12월 31일까지 받을 과세 배당 예상액 (세전 원화). 지난 연도는 0' })
  expectedAmount: string;

  @ApiProperty({ enum: ExpectedDividendBasis, description: 'expectedAmount의 기준. FORECAST = 공시 + 추정 (올해), ANNOUNCED = 공시된 배당만 (내년 이후), FORECAST_FAILED = 추정에 실패해 공시된 배당만 (올해), NONE = 지난 연도' })
  expectedBasis: ExpectedDividendBasis;

  @ApiProperty({ description: '설정에 입력한 이자·다른 금융소득 (setting.otherFinancialIncome, 설정이 없으면 0)' })
  otherAmount: string;

  @ApiProperty({ description: '금융소득 합계 = receivedAmount + expectedAmount + otherAmount' })
  totalAmount: string;

  @ApiProperty({ description: 'totalAmount 중 해외 배당 (외국납부세액공제 대상)' })
  foreignAmount: string;

  @ApiProperty({ description: 'totalAmount 중 국내 개별주식 배당 (배당가산·배당세액공제 대상). ETF·리츠·해외 배당과 otherAmount는 들어가지 않는다' })
  domesticStockAmount: string;

  @ApiProperty({ description: 'domesticStockAmount 중 관리자가 조회 연도의 고배당기업으로 지정한 종목의 배당 (분리과세 신청 대상)' })
  highDividendAmount: string;

  @ApiProperty({ description: '금융소득 종합과세 기준 금액 (20000000)' })
  threshold: string;

  @ApiProperty({ description: 'totalAmount > threshold' })
  exceedsThreshold: boolean;

  @ApiProperty({ description: '환율이 없어 totalAmount에서 빠진 배당이 있으면 true' })
  missingExchangeRate: boolean;

  @ApiProperty({ type: FinancialIncomeTaxDto, nullable: true, description: '2,000만 원을 넘을 때의 추가 세금 (추정치). 설정이 없거나 result가 null이면 null. 배당가산·배당세액공제를 반영하고, 고배당기업 분리과세를 신청하지 않은 값이다' })
  additionalTax: FinancialIncomeTaxDto | null;

  @ApiProperty({ type: HealthInsuranceIncreaseDto, nullable: true, description: '금융소득 때문에 늘어나는 1년 건강보험료 (추정치). 설정이 없거나, 가입 유형을 고르지 않았거나, result가 null이면 null' })
  healthInsurance: HealthInsuranceIncreaseDto | null;
}

export class TaxReserveResponse {
  @ApiProperty({ description: '조회 연도 (귀속연도)' })
  year: number;

  @ApiProperty({ type: [OccupationDto], description: '선택할 수 있는 직종 목록' })
  occupations: OccupationDto[];

  @ApiProperty({ type: TaxReserveSettingDto, nullable: true, description: 'year에 저장된 설정. 그 연도에 저장한 적 없으면 null (다른 연도 값을 복사하지 않음)' })
  setting: TaxReserveSettingDto | null;

  @ApiProperty({ type: [ContractDto], description: 'year의 계약 목록 (start 순). 그 연도에 저장한 적 없으면 빈 배열' })
  contracts: ContractDto[];

  @ApiProperty({ type: [ExpenseItemDto], description: 'year의 월 지출 항목 (sortOrder 순). 그 연도에 저장한 적 없으면 빈 배열' })
  expenses: ExpenseItemDto[];

  @ApiProperty({ type: TaxReserveResultDto, nullable: true, description: '계산 결과 (추정치). 설정이 없거나 조회 연도와 겹치는 계약이 없으면 null' })
  result: TaxReserveResultDto | null;

  @ApiProperty({ type: String, nullable: true, description: '전년도(year − 1)에 저장한 설정·계약·월 지출로 계산한 그해 결정세액(determinedTax, 원). 전년도 설정이 없거나 그해 계산 결과가 null이면 null. 계산에는 쓰지 않으며, 설정 previousYearTax 칸을 채우는 버튼용' })
  previousYearEstimatedTax: string | null;

  @ApiProperty({ type: String, nullable: true, description: '전년도(year − 1)에 저장한 계약으로 계산한 그해 수입(result.revenue와 같은 정의: Σ 월 계약금 × 그해 개월 수, 원). 설정 없이 계약만 있어도 값을 준다. 전년도 계약이 없거나 그해와 겹치는 계약이 없으면 null. 계산에는 쓰지 않으며, 설정 previousYearRevenue 칸을 채우는 버튼용' })
  previousYearContractRevenue: string | null;

  @ApiProperty({ type: FinancialIncomeDto, description: '금융소득(배당) 종합과세 경고용 합계' })
  financialIncome: FinancialIncomeDto;

  @ApiProperty({ type: FinancialIncomeForecastDto, description: '금융소득(이자·배당) 연말 예상과 종합과세 추가 세금. 설정이 없어도 합계는 준다' })
  financialIncomeForecast: FinancialIncomeForecastDto;
}
