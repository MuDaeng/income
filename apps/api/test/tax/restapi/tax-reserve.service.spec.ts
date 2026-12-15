import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AccountType,
  BusinessType,
  Currency,
  ExpenseMode,
  MonthlyExpenseItem,
  MonthlyExpenseKind,
  TaxReserveContract,
  TaxReserveSetting,
} from '@app/common';
import { DividendHistoryCalculator } from '../../../src/balance/dividend-history.calculator.js';
import type { DividendItemDto } from '../../../src/balance/restapi/dto/dividend-history.dto.js';
import { TaxReserveService } from '../../../src/tax/restapi/tax-reserve.service.js';
import { TaxReserveContractWriter } from '../../../src/tax/tax-reserve-contract.writer.js';
import type { UpdateTaxReserveRequest } from '../../../src/tax/restapi/dto/tax-reserve.schema.js';
import { ACCOUNT, accountProviders } from '../../balance/account-providers.js';

vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => {},
}));

const USER = { id: 1, rules: [] };

/** 고용·산재보험료 없는 계약 */
const NO_INSURANCE = { employmentInsurance: '0', industrialAccidentInsurance: '0' };

/** DB에서 읽은 모양 (DECIMAL은 소수 6자리 문자열) */
const SETTING_ROW = {
  id: 1,
  year: 2025,
  businessType: BusinessType.VAT_INVOICE,
  occupation: 'DEVELOPER' as const,
  businessStartYear: 2020,
  previousYearRevenue: '84000000.000000',
  expenseMode: ExpenseMode.RATE,
  bookExpenses: '0.000000',
  dependents: 1,
  yellowUmbrella: '0.000000',
  otherDeductions: '0.000000',
  startupReductionRate: 0,
  startupReductionStartYear: null,
  pensionSavings: '0.000000',
  irpContribution: '0.000000',
  doubleEntryBookkeeping: false,
  electronicFiling: true,
  otherTaxCredits: '0.000000',
  previousYearTax: null,
  hometownDonation: '0.000000',
  excludeNoBookkeepingPenalty: false,
  laborInsurance: false,
};

/** DB에서 읽은 2025년 계약 (start 순으로 조회) */
const CONTRACT_ROWS = [
  { userId: 1, year: 2025, start: '2025-01', end: '2025-06', monthlyAmount: '7000000.000000', employmentInsurance: '0.000000', industrialAccidentInsurance: '0.000000' },
  { userId: 1, year: 2025, start: '2025-07', end: null, monthlyAmount: '7000000.000000', employmentInsurance: '0.000000', industrialAccidentInsurance: '0.000000' },
];

const item = (overrides: Partial<DividendItemDto>): DividendItemDto => ({
  securityId: 'KR7005930003',
  name: '삼성전자',
  currency: Currency.KRW,
  noticeDate: '2025-03-31',
  exDividendDate: '2025-03-30',
  paymentDate: '2025-04-20',
  perShareAmount: '361',
  quantity: '10',
  amount: '3610',
  taxAmount: '555',
  taxFree: false,
  afterTaxAmount: '3055',
  afterTaxUsdAmount: null,
  afterTaxKrwAmount: '3055',
  usdAmount: null,
  krwAmount: '3610',
  exchangeRate: null,
  exchangeRateDate: null,
  ...overrides,
});

const history = (paid: DividendItemDto[], scheduled: DividendItemDto[] = []) => ({
  from: '2025-01-01',
  to: '2025-12-31',
  total: {},
  months: [{ month: '2025-04', summary: {}, items: paid }],
  scheduled: { total: {}, items: scheduled },
});

describe('TaxReserveService', () => {
  const settingRepository = { findOneBy: vi.fn(), save: vi.fn() };
  const expenseRepository = { find: vi.fn(), delete: vi.fn(), insert: vi.fn() };
  const contractRepository = { find: vi.fn(), delete: vi.fn(), insert: vi.fn() };
  const dividendHistoryCalculator = { calculate: vi.fn() };

  const build = async (accounts = [ACCOUNT]) => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaxReserveService,
        TaxReserveContractWriter,
        { provide: getRepositoryToken(TaxReserveSetting), useValue: settingRepository },
        { provide: getRepositoryToken(MonthlyExpenseItem), useValue: expenseRepository },
        { provide: getRepositoryToken(TaxReserveContract), useValue: contractRepository },
        { provide: DividendHistoryCalculator, useValue: dividendHistoryCalculator },
        ...accountProviders(accounts),
      ],
    }).compile();
    return moduleRef.get(TaxReserveService);
  };

  beforeEach(() => {
    vi.resetAllMocks();
    expenseRepository.find.mockResolvedValue([]);
    contractRepository.find.mockResolvedValue([]);
    dividendHistoryCalculator.calculate.mockResolvedValue(history([]));
  });

  it('설정이 없으면 setting·result null, 직종 목록과 금융소득은 돌려준다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();

    const response = await service.getTaxReserve(USER, { year: 2025 });

    expect(response).toEqual({
      year: 2025,
      occupations: [{ code: 'DEVELOPER', label: '개발자' }],
      setting: null,
      contracts: [],
      expenses: [],
      result: null,
      previousYearEstimatedTax: null,
      previousYearContractRevenue: null,
      financialIncome: {
        krwAmount: '0',
        threshold: '20000000',
        exceeds: false,
        missingExchangeRate: false,
      },
    });
    expect(settingRepository.findOneBy).toHaveBeenCalledWith({ id: 1, year: 2025 });
    expect(settingRepository.findOneBy).toHaveBeenCalledWith({ id: 1, year: 2024 });
  });

  it('저장된 설정·계약·지출을 원 단위로 돌려주고 그 해 결과를 계산한다', async () => {
    settingRepository.findOneBy.mockResolvedValue(SETTING_ROW);
    contractRepository.find.mockResolvedValue(CONTRACT_ROWS);
    expenseRepository.find.mockResolvedValue([
      { userId: 1, name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000.000000', sequence: 1 },
    ]);
    const service = await build();

    const response = await service.getTaxReserve(USER, { year: 2025 });

    expect(expenseRepository.find).toHaveBeenCalledWith({
      where: { userId: 1, year: 2025 },
      order: { sequence: 'ASC' },
    });
    expect(contractRepository.find).toHaveBeenCalledWith({
      where: { userId: 1, year: 2025 },
      order: { start: 'ASC' },
    });
    expect(response.contracts).toEqual([
      { start: '2025-01', end: '2025-06', monthlyAmount: '7000000', ...NO_INSURANCE },
      { start: '2025-07', end: null, monthlyAmount: '7000000', ...NO_INSURANCE },
    ]);
    expect(response.setting).toMatchObject({
      previousYearRevenue: '84000000',
      bookExpenses: '0',
      previousYearTax: null,
      hometownDonation: '0',
      excludeNoBookkeepingPenalty: false,
    });
    expect(response.expenses).toEqual([
      { name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000', sortOrder: 0 },
    ]);
    expect(response.result).toMatchObject({
      months: 12,
      revenue: '84000000',
      monthlyExpenses: '2000000',
      periods: [
        { start: '2025-01', end: '2025-06', monthlyReserve: '858452', monthlyRemaining: '4141548' },
        { start: '2025-07', end: '2025-12', monthlyReserve: '858452', monthlyRemaining: '4141548' },
      ],
    });
    expect(response.year).toBe(2025);
  });

  it('저장된 계약이 조회 연도와 겹치지 않으면 result null', async () => {
    settingRepository.findOneBy.mockResolvedValue(SETTING_ROW);
    contractRepository.find.mockResolvedValue(CONTRACT_ROWS);
    const service = await build();

    expect((await service.getTaxReserve(USER, { year: 2024 })).result).toBeNull();
  });

  it('PUT은 body year의 설정을 저장하고 그 연도 계약·지출 목록을 지운 뒤 배열 순서대로 다시 넣는다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;
    const input: UpdateTaxReserveRequest = {
      ...fields,
      previousYearRevenue: '84000000',
      bookExpenses: '0',
      yellowUmbrella: '0',
      otherDeductions: '0',
      pensionSavings: '0',
      irpContribution: '0',
      otherTaxCredits: '0',
      hometownDonation: '0',
      occupation: 'DEVELOPER',
      contracts: [
        { start: '2025-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
        { start: '2025-01', end: '2025-06', monthlyAmount: '3700000', ...NO_INSURANCE },
      ],
      expenses: [
        { name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000' },
        { name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '800000' },
      ],
    };

    await service.updateTaxReserve(USER, input);

    const { expenses: _expenses, contracts: _contracts, ...setting } = input;
    expect(settingRepository.save).toHaveBeenCalledWith({ id: 1, ...setting });
    expect(contractRepository.delete).toHaveBeenCalledWith({ userId: 1, year: 2025 });
    expect(contractRepository.insert).toHaveBeenCalledWith([
      { userId: 1, year: 2025, start: '2025-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
      { userId: 1, year: 2025, start: '2025-01', end: '2025-06', monthlyAmount: '3700000', ...NO_INSURANCE },
    ]);
    expect(contractRepository.delete.mock.invocationCallOrder[0]).toBeLessThan(
      contractRepository.insert.mock.invocationCallOrder[0],
    );
    expect(expenseRepository.delete).toHaveBeenCalledWith({ userId: 1, year: 2025 });
    expect(expenseRepository.insert).toHaveBeenCalledWith([
      { userId: 1, year: 2025, name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000', sequence: 1 },
      { userId: 1, year: 2025, name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '800000', sequence: 2 },
    ]);
    expect(expenseRepository.delete.mock.invocationCallOrder[0]).toBeLessThan(
      expenseRepository.insert.mock.invocationCallOrder[0],
    );
  });

  it('PUT에 지출이 없으면 지우기만 한다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;

    await service.updateTaxReserve(USER, {
      ...fields,
      contracts: [{ start: '2025-01', end: null, monthlyAmount: '7000000', ...NO_INSURANCE }],
      expenses: [],
    });

    expect(expenseRepository.delete).toHaveBeenCalledWith({ userId: 1, year: 2025 });
    expect(expenseRepository.insert).not.toHaveBeenCalled();
  });

  it('특수고용 고용·산재보험: PUT으로 저장한 laborInsurance와 계약별 보험료를 GET이 그대로 돌려주고 계산에 쓴다', async () => {
    // 저장한 값을 DB처럼 돌려준다 (DECIMAL은 소수 6자리 문자열)
    const decimal = (value: string) => `${value}.000000`;
    settingRepository.save.mockImplementation((row: Record<string, unknown>) => {
      settingRepository.findOneBy.mockImplementation((where: { year: number }) =>
        Promise.resolve(where.year === row.year ? row : null),
      );
      return Promise.resolve(row);
    });
    contractRepository.insert.mockImplementation(
      (rows: { year: number; monthlyAmount: string; employmentInsurance: string; industrialAccidentInsurance: string }[]) => {
        const stored = rows.map((row) => ({
          ...row,
          monthlyAmount: decimal(row.monthlyAmount),
          employmentInsurance: decimal(row.employmentInsurance),
          industrialAccidentInsurance: decimal(row.industrialAccidentInsurance),
        }));
        contractRepository.find.mockImplementation(({ where }: { where: { year: number } }) =>
          Promise.resolve(stored.filter((row) => row.year === where.year)),
        );
        return Promise.resolve();
      },
    );
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;
    const contract = {
      start: '2025-01',
      end: null,
      monthlyAmount: '7000000',
      employmentInsurance: '56000',
      industrialAccidentInsurance: '14000',
    };

    await service.updateTaxReserve(USER, {
      ...fields,
      laborInsurance: true,
      contracts: [contract],
      expenses: [],
    });
    const response = await service.getTaxReserve(USER, { year: 2025 });

    expect(contractRepository.insert).toHaveBeenCalledWith([
      { userId: 1, year: 2025, ...contract },
    ]);
    expect(response.setting?.laborInsurance).toBe(true);
    expect(response.contracts).toEqual([contract]);
    expect(response.result?.laborInsuranceYear).toBe('840000');
    expect(response.result?.periods).toMatchObject([
      { monthlyLaborInsurance: '70000', monthlyDeposit: '7630000' },
    ]);
  });

  it('PUT 뒤 계약은 입력 순서와 상관없이 start 순, 월 지출은 입력 순서대로 sortOrder 0부터 나온다', async () => {
    /** 넣은 행을 DB처럼 거꾸로 쌓아 두고, 조회하면 where로 거른 뒤 order의 컬럼으로 정렬해 돌려준다 */
    const remember = (repository: typeof contractRepository) => {
      let rows: Record<string, string | number>[] = [];
      repository.insert.mockImplementation((inserted: typeof rows) => {
        rows = [...inserted].reverse();
        return Promise.resolve();
      });
      repository.find.mockImplementation(
        ({ where, order }: { where: { year: number }; order: Record<string, 'ASC'> }) => {
          const [key] = Object.keys(order);
          return Promise.resolve(
            rows
              .filter((row) => row.year === where.year)
              .sort((a, b) => (a[key] < b[key] ? -1 : 1)),
          );
        },
      );
    };
    remember(contractRepository);
    remember(expenseRepository);
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;

    const response = await service.updateTaxReserve(USER, {
      ...fields,
      contracts: [
        { start: '2025-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
        { start: '2025-01', end: '2025-03', monthlyAmount: '3700000', ...NO_INSURANCE },
        { start: '2025-04', end: '2025-06', monthlyAmount: '4000000', ...NO_INSURANCE },
      ],
      expenses: [
        { name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '800000' },
        { name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000' },
        { name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '1500000' },
      ],
    });

    expect(response.contracts.map(({ start }) => start)).toEqual(['2025-01', '2025-04', '2025-07']);
    expect(response.expenses.map(({ name, sortOrder }) => ({ name, sortOrder }))).toEqual([
      { name: '월세', sortOrder: 0 },
      { name: '국민연금', sortOrder: 1 },
      { name: '생활비', sortOrder: 2 },
    ]);
  });

  describe('연도별 설정·계약·지출', () => {
    /** DB 대신 쓰는 연도별 행. findOneBy·find는 where 조건(사용자·연도)으로 거른다 */
    const SETTINGS = [
      { ...SETTING_ROW, year: 2025, previousYearRevenue: '84000000.000000' },
      { ...SETTING_ROW, year: 2026, previousYearRevenue: '90000000.000000' },
    ];
    const EXPENSES = [
      { userId: 1, year: 2025, name: '2025 생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000.000000', sequence: 1 },
      { userId: 1, year: 2026, name: '2026 생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2500000.000000', sequence: 1 },
    ];
    const CONTRACTS = [
      { userId: 1, year: 2025, start: '2025-01', end: null, monthlyAmount: '7000000.000000', employmentInsurance: '0.000000', industrialAccidentInsurance: '0.000000' },
      { userId: 1, year: 2026, start: '2026-03', end: '2026-12', monthlyAmount: '5000000.000000', employmentInsurance: '0.000000', industrialAccidentInsurance: '0.000000' },
    ];
    const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
      Object.entries(where).every(([key, value]) => row[key] === value);

    beforeEach(() => {
      settingRepository.findOneBy.mockImplementation((where: Record<string, unknown>) =>
        Promise.resolve(SETTINGS.find((row) => matches(row, where)) ?? null),
      );
      expenseRepository.find.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(EXPENSES.filter((row) => matches(row, where))),
      );
      contractRepository.find.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(CONTRACTS.filter((row) => matches(row, where))),
      );
    });

    it('조회 연도의 설정·계약·지출만 돌려주고 계산에도 그 연도 계약만 쓴다', async () => {
      const service = await build();

      const y2025 = await service.getTaxReserve(USER, { year: 2025 });
      const y2026 = await service.getTaxReserve(USER, { year: 2026 });

      expect(y2025.setting?.previousYearRevenue).toBe('84000000');
      expect(y2025.expenses.map((e) => e.name)).toEqual(['2025 생활비']);
      expect(y2025.result?.monthlyExpenses).toBe('2000000');
      expect(y2025.contracts).toEqual([{ start: '2025-01', end: null, monthlyAmount: '7000000', ...NO_INSURANCE }]);
      // end null = 2025년 12월까지 (2026년으로 넘어가지 않는다)
      expect(y2025.result).toMatchObject({ months: 12, revenue: '84000000' });
      expect(y2025.result?.periods).toMatchObject([{ start: '2025-01', end: '2025-12' }]);
      expect(y2026.setting?.previousYearRevenue).toBe('90000000');
      expect(y2026.expenses.map((e) => e.name)).toEqual(['2026 생활비']);
      expect(y2026.result?.monthlyExpenses).toBe('2500000');
      expect(y2026.contracts).toEqual([{ start: '2026-03', end: '2026-12', monthlyAmount: '5000000', ...NO_INSURANCE }]);
      expect(y2026.result).toMatchObject({ months: 10, revenue: '50000000' });
    });

    it('저장한 적 없는 연도는 앞 연도를 복사하지 않고 setting null·contracts []·expenses []·result null', async () => {
      const service = await build();

      const response = await service.getTaxReserve(USER, { year: 2027 });

      expect(response.year).toBe(2027);
      expect(response.setting).toBeNull();
      expect(response.expenses).toEqual([]);
      expect(response.result).toBeNull();
      expect(response.contracts).toEqual([]);
    });

    it('previousYearEstimatedTax는 전년도 설정·계약·지출로 계산한 결정세액이고, 전년도 설정이 없으면 null', async () => {
      const service = await build();

      const y2025 = await service.getTaxReserve(USER, { year: 2025 });
      const y2026 = await service.getTaxReserve(USER, { year: 2026 });

      expect(y2025.previousYearEstimatedTax).toBeNull();
      expect(y2025.result?.determinedTax).toMatch(/^[1-9]\d+$/);
      expect(y2026.previousYearEstimatedTax).toBe(y2025.result?.determinedTax);
    });

    it('전년도 설정은 있어도 그해 계약이 없어 result가 null이면 previousYearEstimatedTax null', async () => {
      contractRepository.find.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(CONTRACTS.filter((row) => row.year === 2026 && matches(row, where))),
      );
      const service = await build();

      const response = await service.getTaxReserve(USER, { year: 2026 });

      expect(response.result).not.toBeNull();
      expect(response.previousYearEstimatedTax).toBeNull();
    });

    it('previousYearContractRevenue는 전년도 계약으로 계산한 그해 수입(result.revenue)이고, 전년도 계약이 없으면 null', async () => {
      const service = await build();

      const y2025 = await service.getTaxReserve(USER, { year: 2025 });
      const y2026 = await service.getTaxReserve(USER, { year: 2026 });

      expect(y2025.previousYearContractRevenue).toBeNull();
      // 2025-01 ~ (end null = 12월) × 7,000,000
      expect(y2026.previousYearContractRevenue).toBe('84000000');
      expect(y2026.previousYearContractRevenue).toBe(y2025.result?.revenue);
    });

    it('전년도 설정 없이 계약만 있어도 previousYearContractRevenue는 계약만으로 계산한다 (previousYearEstimatedTax는 null)', async () => {
      settingRepository.findOneBy.mockImplementation((where: Record<string, unknown>) =>
        Promise.resolve(SETTINGS.find((row) => row.year === 2026 && matches(row, where)) ?? null),
      );
      const service = await build();

      const response = await service.getTaxReserve(USER, { year: 2026 });

      expect(response.previousYearEstimatedTax).toBeNull();
      expect(response.previousYearContractRevenue).toBe('84000000');
    });

    it('경비율 판정은 입력한 previousYearRevenue만 쓴다: 비면 전년도 계약 수입이 있어도 PREV_REVENUE_MISSING', async () => {
      const original = SETTINGS[1];
      SETTINGS[1] = { ...original, previousYearRevenue: null as never };
      const service = await build();

      const empty = await service.getTaxReserve(USER, { year: 2026 });
      expect(empty.previousYearContractRevenue).toBe('84000000');
      expect(empty.result?.expenseMethodReason).toBe('PREV_REVENUE_MISSING');

      SETTINGS[1] = { ...original, previousYearRevenue: '30000000.000000' };
      expect((await service.getTaxReserve(USER, { year: 2026 })).result?.expenseMethodReason).toBe('PREV_REVENUE_BELOW');
      SETTINGS[1] = original;
    });

    it('중간예납은 입력한 previousYearTax만 쓴다: 비면 전년도 추정값이 있어도 0, 입력하면 그 절반 (50만 원 미만은 0)', async () => {
      const service = await build();

      const empty = await service.getTaxReserve(USER, { year: 2026 });
      expect(empty.previousYearEstimatedTax).not.toBeNull();
      expect(empty.result?.interimPrepayment).toBe('0');

      SETTINGS[1] = { ...SETTINGS[1], previousYearTax: '3000000.000000' as never };
      expect((await service.getTaxReserve(USER, { year: 2026 })).result?.interimPrepayment).toBe('1500000');

      SETTINGS[1] = { ...SETTINGS[1], previousYearTax: '999999.000000' as never };
      expect((await service.getTaxReserve(USER, { year: 2026 })).result?.interimPrepayment).toBe('0');
      SETTINGS[1] = { ...SETTINGS[1], previousYearTax: null };
    });

    it('PUT 응답은 올해가 아니라 body year 기준이고, 계약·지출 교체는 그 연도에만 적용한다', async () => {
      const service = await build();
      const { id: _id, ...fields } = SETTINGS[0];

      const response = await service.updateTaxReserve(USER, {
        ...fields,
        year: 2025,
        previousYearRevenue: '84000000',
        contracts: [{ start: '2025-01', end: null, monthlyAmount: '7000000', ...NO_INSURANCE }],
        expenses: [],
      });

      expect(response.year).toBe(2025);
      expect(response.setting?.previousYearRevenue).toBe('84000000');
      expect(settingRepository.findOneBy).toHaveBeenCalledWith({ id: 1, year: 2025 });
      expect(expenseRepository.delete.mock.calls).toEqual([[{ userId: 1, year: 2025 }]]);
      expect(contractRepository.delete.mock.calls).toEqual([[{ userId: 1, year: 2025 }]]);
    });
  });

  it('금융소득: 일반 계좌마다 갱신 없이 그 해 배당을 계산해 비과세 지정분을 빼고 지급 예정분까지 더한다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build([
      ACCOUNT,
      { ...ACCOUNT, id: 2, accountType: AccountType.ISA },
      { ...ACCOUNT, id: 3 },
    ]);
    dividendHistoryCalculator.calculate.mockImplementation(
      (_user: unknown, input: { accountId: number }) =>
        Promise.resolve(
          input.accountId === 1
            ? history(
                [item({ krwAmount: '15000000' }), item({ krwAmount: '9000000', taxFree: true, taxAmount: '0' })],
                [item({ paymentDate: '2025-12-30', krwAmount: '4000000' })],
              )
            : history([
                item({ currency: Currency.USD, krwAmount: '1000001', usdAmount: '700.000000' }),
                item({ currency: Currency.USD, krwAmount: null, usdAmount: '10.000000' }),
              ]),
        ),
    );

    const { financialIncome } = await service.getTaxReserve(USER, { year: 2025 });

    expect(dividendHistoryCalculator.calculate.mock.calls).toEqual([
      [USER, { from: '2025-01-01', to: '2025-12-31', accountId: 1 }, undefined, false],
      [USER, { from: '2025-01-01', to: '2025-12-31', accountId: 3 }, undefined, false],
    ]);
    expect(financialIncome).toEqual({
      krwAmount: '20000001',
      threshold: '20000000',
      exceeds: true,
      missingExchangeRate: true,
    });
  });
});
