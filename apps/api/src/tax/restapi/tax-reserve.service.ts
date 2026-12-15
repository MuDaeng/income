import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import {
  MonthlyExpenseItem,
  TaxReserveContract,
  TaxReserveSetting,
  todayInSeoul,
  toKrw,
} from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { DividendHistoryCalculator } from '../../balance/dividend-history.calculator.js';
import { isTaxedAccount } from '../../balance/dividend-tax.js';
import { sumDecimals } from '../../balance/money.js';
import type { DividendItemDto } from '../../balance/restapi/dto/dividend-history.dto.js';
import { AccountReader } from '../../user/account.reader.js';
import { calculateTaxReserve, contractRevenueOf } from '../tax-reserve-calculator.js';
import { TaxReserveContractWriter } from '../tax-reserve-contract.writer.js';
import { OCCUPATIONS } from '../tax-tables.js';
import type {
  ContractDto,
  ExpenseItemDto,
  FinancialIncomeDto,
  TaxReserveResponse,
  TaxReserveSettingDto,
} from './dto/tax-reserve.dto.js';
import type {
  TaxReserveQuery,
  UpdateTaxReserveRequest,
} from './dto/tax-reserve.schema.js';

/** 금융소득 종합과세 기준 (이자·배당 합계 연 2,000만 원 초과) */
export const FINANCIAL_INCOME_THRESHOLD = '20000000';

@Injectable()
export class TaxReserveService {
  constructor(
    @InjectRepository(TaxReserveSetting)
    private readonly settingRepository: Repository<TaxReserveSetting>,
    @InjectRepository(MonthlyExpenseItem)
    private readonly expenseRepository: Repository<MonthlyExpenseItem>,
    @InjectRepository(TaxReserveContract)
    private readonly contractRepository: Repository<TaxReserveContract>,
    private readonly dividendHistoryCalculator: DividendHistoryCalculator,
    private readonly accountReader: AccountReader,
    private readonly contractWriter: TaxReserveContractWriter,
  ) {}

  /**
   * year(생략 = 올해)의 세금 적립 설정·계약·월 지출과 그 해 계산 결과, 과세 배당 합계,
   * 전년도(year − 1) 저장값으로 계산한 결정세액(previousYearEstimatedTax)과 전년도 계약 수입(previousYearContractRevenue).
   * 그 연도에 저장한 값이 없으면 다른 연도 값을 가져오지 않는다 (setting null, contracts·expenses [])
   */
  async getTaxReserve(
    authUser: AuthUser,
    query: TaxReserveQuery,
  ): Promise<TaxReserveResponse> {
    const year = query.year ?? currentYear();
    const { setting, contracts, expenses, result } = await this.yearOf(authUser.id, year);
    const previousYear = await this.yearOf(authUser.id, year - 1);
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
      financialIncome: await this.financialIncome(authUser, year),
    };
  }

  /**
   * input.year의 설정 저장과 그 연도 계약·월 지출 목록 통째 교체 (다른 연도는 그대로, 한 트랜잭션).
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
          name: expense.name,
          kind: expense.kind,
          monthlyAmount: expense.monthlyAmount,
          sortOrder: index,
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
        order: { start: 'ASC', id: 'ASC' },
      })
    ).map(toContractDto);
    const expenses = (
      await this.expenseRepository.find({
        where: { userId, year },
        order: { sortOrder: 'ASC', id: 'ASC' },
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

  /**
   * 그 해 지급일(지급 예정 포함)의 과세 배당 세전 원화 합계. 일반(NORMAL) 계좌마다 배당 내역을 계산해
   * 비과세 지정 배당(taxFree)을 뺀다. 외부 갱신 없이 저장된 배당·환율만 쓴다
   */
  private async financialIncome(
    authUser: AuthUser,
    year: number,
  ): Promise<FinancialIncomeDto> {
    const taxedAccounts = (await this.accountReader.findByUser(authUser.id)).filter(
      (account) => isTaxedAccount(account.accountType),
    );
    const items: DividendItemDto[] = [];
    for (const account of taxedAccounts) {
      const history = await this.dividendHistoryCalculator.calculate(
        authUser,
        { from: `${year}-01-01`, to: `${year}-12-31`, accountId: account.id },
        undefined,
        false,
      );
      items.push(
        ...history.months.flatMap((month) => month.items),
        ...history.scheduled.items,
      );
    }
    const taxed = items.filter((item) => !item.taxFree);
    const krwAmount = toKrw(sumDecimals(taxed.map((item) => item.krwAmount)));
    return {
      krwAmount,
      threshold: FINANCIAL_INCOME_THRESHOLD,
      exceeds: new Decimal(krwAmount).gt(FINANCIAL_INCOME_THRESHOLD),
      missingExchangeRate: taxed.some((item) => item.krwAmount === null),
    };
  }
}

const currentYear = (): number => Number(todayInSeoul().slice(0, 4));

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
  sortOrder: entity.sortOrder,
});
