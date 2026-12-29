import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import {
  MonthlyExpenseItem,
  sumDecimals,
  TaxReserveContract,
  TaxReserveSetting,
  todayInSeoul,
  toKrw,
} from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { type FinancialIncome, FinancialIncomeCalculator } from '../financial-income.calculator.js';
import { calculateFinancialIncomeTax } from '../financial-income-tax.js';
import { calculateHealthInsuranceIncrease } from '../health-insurance-increase.js';
import {
  calculateTaxReserve,
  clipToYear,
  contractRevenueOf,
  type TaxReserveResult,
} from '../tax-reserve-calculator.js';
import { TaxReserveContractWriter } from '../tax-reserve-contract.writer.js';
import { FINANCIAL_INCOME_THRESHOLD, OCCUPATIONS } from '../tax-tables.js';
import type {
  ContractDto,
  ExpenseItemDto,
  FinancialIncomeDto,
  FinancialIncomeForecastDto,
  TaxReserveResponse,
  TaxReserveSettingDto,
} from './dto/tax-reserve.dto.js';
import type {
  TaxReserveQuery,
  UpdateTaxReserveRequest,
} from './dto/tax-reserve.schema.js';

@Injectable()
export class TaxReserveService {
  constructor(
    @InjectRepository(TaxReserveSetting)
    private readonly settingRepository: Repository<TaxReserveSetting>,
    @InjectRepository(MonthlyExpenseItem)
    private readonly expenseRepository: Repository<MonthlyExpenseItem>,
    @InjectRepository(TaxReserveContract)
    private readonly contractRepository: Repository<TaxReserveContract>,
    private readonly financialIncomeCalculator: FinancialIncomeCalculator,
    private readonly contractWriter: TaxReserveContractWriter,
  ) {}

  /**
   * year(생략 = 올해)의 세금 적립 설정·계약·월 지출과 그 해 계산 결과, 과세 배당 합계와 연말 예상,
   * 전년도(year − 1) 저장값으로 계산한 결정세액(previousYearEstimatedTax)과 전년도 계약 수입(previousYearContractRevenue).
   * 그 연도에 저장한 값이 없으면 다른 연도 값을 가져오지 않는다 (setting null, contracts·expenses [])
   */
  async getTaxReserve(
    authUser: AuthUser,
    query: TaxReserveQuery,
  ): Promise<TaxReserveResponse> {
    const today = todayInSeoul();
    const year = query.year ?? Number(today.slice(0, 4));
    const { setting, contracts, expenses, result } = await this.yearOf(authUser.id, year);
    const previousYear = await this.yearOf(authUser.id, year - 1);
    const financialIncome = await this.financialIncomeCalculator.calculate(
      authUser,
      year,
      today,
    );
    return {
      year,
      occupations: Object.entries(OCCUPATIONS).map(([code, { label }]) => ({
        code,
        label,
      })),
      setting,
      contracts,
      expenses,
      result,
      previousYearEstimatedTax: previousYear.result?.determinedTax ?? null,
      previousYearContractRevenue: previousYear.revenue,
      financialIncome: toFinancialIncomeDto(financialIncome),
      financialIncomeForecast: toForecastDto(year, today, financialIncome, setting, result),
    };
  }

  /**
   * input.year의 설정 저장과 그 연도 계약·월 지출 목록 통째 교체 (다른 연도는 그대로, 한 트랜잭션).
   * 생략한 paidNextMonth·otherFinancialIncome·healthInsuranceType은 저장된 값을 유지한다 (save는 undefined인 컬럼을 건드리지 않는다).
   * 응답은 input.year 기준 GET과 같다
   */
  @Transactional()
  async updateTaxReserve(
    authUser: AuthUser,
    input: UpdateTaxReserveRequest,
  ): Promise<TaxReserveResponse> {
    const { year, contracts, expenses, ...setting } = input;
    await this.settingRepository.save({ id: authUser.id, year, ...setting });
    await this.contractWriter.replaceYear(authUser.id, year, contracts);
    await this.expenseRepository.delete({ userId: authUser.id, year });
    if (expenses.length > 0) {
      await this.expenseRepository.insert(
        expenses.map((expense, index) => ({
          userId: authUser.id,
          year,
          sequence: index + 1,
          name: expense.name,
          kind: expense.kind,
          monthlyAmount: expense.monthlyAmount,
        })),
      );
    }
    return this.getTaxReserve(authUser, { year });
  }

  /**
   * (userId, year)에 저장한 설정·계약·월 지출과 그것으로 계산한 결과 (설정이 없거나 그 해 계약이 없으면 result null).
   * revenue는 그 해 계약 수입: result가 있으면 result.revenue, 설정이 없으면 계약만으로 계산 (겹치는 계약이 없으면 null)
   */
  private async yearOf(userId: number, year: number) {
    const entity = await this.settingRepository.findOneBy({ id: userId, year });
    const contracts = (
      await this.contractRepository.find({
        where: { userId, year },
        order: { start: 'ASC' },
      })
    ).map(toContractDto);
    const expenses = (
      await this.expenseRepository.find({
        where: { userId, year },
        order: { sequence: 'ASC' },
      })
    ).map(toExpenseItemDto);
    const setting = entity ? toSettingDto(entity) : null;
    const result = setting ? calculateTaxReserve(year, setting, contracts, expenses) : null;
    return {
      setting,
      contracts,
      expenses,
      result,
      revenue: result?.revenue ?? contractRevenueOf(year, contracts)?.revenue.toFixed(0) ?? null,
    };
  }
}

/** 기존 경고용 합계: 그 해 지급분 + 공시된 지급 예정분 (추정 배당과 입력한 금액은 없음) */
const toFinancialIncomeDto = ({ received, announced }: FinancialIncome): FinancialIncomeDto => {
  const krwAmount = toKrw(sumDecimals([received.krwAmount, announced.krwAmount]));
  return {
    krwAmount,
    threshold: FINANCIAL_INCOME_THRESHOLD,
    exceeds: new Decimal(krwAmount).gt(FINANCIAL_INCOME_THRESHOLD),
    missingExchangeRate: received.missingExchangeRate || announced.missingExchangeRate,
  };
};

/** 연말까지의 금융소득 예상과 2,000만 원을 넘을 때의 추가 세금, 늘어나는 건강보험료 */
const toForecastDto = (
  year: number,
  today: string,
  { received, expected, expectedBasis }: FinancialIncome,
  setting: TaxReserveSettingDto | null,
  result: TaxReserveResult | null,
): FinancialIncomeForecastDto => {
  const otherAmount = setting?.otherFinancialIncome ?? '0';
  const foreignAmount = toKrw(
    sumDecimals([received.foreignKrwAmount, expected.foreignKrwAmount]),
  );
  const domesticStockAmount = toKrw(
    sumDecimals([received.domesticStockKrwAmount, expected.domesticStockKrwAmount]),
  );
  const highDividendAmount = toKrw(
    sumDecimals([received.highDividendKrwAmount, expected.highDividendKrwAmount]),
  );
  const totalAmount = toKrw(
    sumDecimals([received.krwAmount, expected.krwAmount, otherAmount]),
  );
  return {
    receivedAmount: received.krwAmount,
    expectedAmount: expected.krwAmount,
    expectedBasis,
    otherAmount,
    totalAmount,
    foreignAmount,
    domesticStockAmount,
    highDividendAmount,
    threshold: FINANCIAL_INCOME_THRESHOLD,
    exceedsThreshold: new Decimal(totalAmount).gt(FINANCIAL_INCOME_THRESHOLD),
    missingExchangeRate: received.missingExchangeRate || expected.missingExchangeRate,
    additionalTax:
      setting && result
        ? calculateFinancialIncomeTax(
            year,
            setting,
            result,
            {
              domesticAmount: toKrw(new Decimal(totalAmount).minus(foreignAmount)),
              foreignAmount,
              domesticStockAmount,
              highDividendAmount,
            },
            remainingMonthsOf(year, today),
          )
        : null,
    healthInsurance:
      setting?.healthInsuranceType && result
        ? calculateHealthInsuranceIncrease(
            year,
            setting.healthInsuranceType,
            result.incomeAmount,
            totalAmount,
          )
        : null,
  };
};

/** year에 세금을 모을 수 있는 남은 개월 수 (이번 달 포함). 지난 연도 0, 내년 이후 12 */
const remainingMonthsOf = (year: number, today: string): number => {
  const thisMonth = today.slice(0, 7);
  return clipToYear(year, thisMonth, null)?.months ?? 0;
};

/** DECIMAL(20,6) 문자열('7000000.000000')을 원 단위 정수 문자열로 (null은 그대로) */
const wonOrNull = (value: string | null): string | null =>
  value === null ? null : toKrw(value);

const toSettingDto = (entity: TaxReserveSetting): TaxReserveSettingDto => ({
  businessType: entity.businessType,
  occupation: entity.occupation,
  businessStartYear: entity.businessStartYear,
  previousYearRevenue: wonOrNull(entity.previousYearRevenue),
  expenseMode: entity.expenseMode,
  bookExpenses: toKrw(entity.bookExpenses),
  dependents: entity.dependents,
  yellowUmbrella: toKrw(entity.yellowUmbrella),
  otherDeductions: toKrw(entity.otherDeductions),
  startupReductionRate: entity.startupReductionRate,
  startupReductionStartYear: entity.startupReductionStartYear,
  pensionSavings: toKrw(entity.pensionSavings),
  irpContribution: toKrw(entity.irpContribution),
  doubleEntryBookkeeping: entity.doubleEntryBookkeeping,
  electronicFiling: entity.electronicFiling,
  otherTaxCredits: toKrw(entity.otherTaxCredits),
  previousYearTax: wonOrNull(entity.previousYearTax),
  hometownDonation: toKrw(entity.hometownDonation),
  excludeNoBookkeepingPenalty: entity.excludeNoBookkeepingPenalty,
  laborInsurance: entity.laborInsurance,
  paidNextMonth: entity.paidNextMonth,
  otherFinancialIncome: toKrw(entity.otherFinancialIncome),
  healthInsuranceType: entity.healthInsuranceType,
});

const toContractDto = (entity: TaxReserveContract): ContractDto => ({
  start: entity.start,
  end: entity.end,
  monthlyAmount: toKrw(entity.monthlyAmount),
  employmentInsurance: toKrw(entity.employmentInsurance),
  industrialAccidentInsurance: toKrw(entity.industrialAccidentInsurance),
});

const toExpenseItemDto = (entity: MonthlyExpenseItem): ExpenseItemDto => ({
  name: entity.name,
  kind: entity.kind,
  monthlyAmount: toKrw(entity.monthlyAmount),
  sortOrder: entity.sequence - 1,
});
