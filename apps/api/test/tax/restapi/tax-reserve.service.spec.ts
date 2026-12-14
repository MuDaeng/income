import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AccountType,
  BusinessType,
  Currency,
  ExpenseMode,
  MonthlyExpenseItem,
  MonthlyExpenseKind,
  TaxReserveSetting,
} from '@app/common';
import { DividendHistoryCalculator } from '../../../src/balance/dividend-history.calculator.js';
import type { DividendItemDto } from '../../../src/balance/restapi/dto/dividend-history.dto.js';
import { TaxReserveService } from '../../../src/tax/restapi/tax-reserve.service.js';
import type { UpdateTaxReserveRequest } from '../../../src/tax/restapi/dto/tax-reserve.schema.js';
import { ACCOUNT, accountProviders } from '../../balance/account-providers.js';

vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => {},
}));

const USER = { id: 1, rules: [] };

/** DB에서 읽은 모양 (DECIMAL은 소수 6자리 문자열) */
const SETTING_ROW = {
  id: 1,
  businessType: BusinessType.VAT_INVOICE,
  monthlyAmount: '7000000.000000',
  contractStart: '2025-01',
  contractEnd: null,
  occupation: 'DEVELOPER',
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
};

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
  const dividendHistoryCalculator = { calculate: vi.fn() };

  const build = async (accounts = [ACCOUNT]) => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaxReserveService,
        { provide: getRepositoryToken(TaxReserveSetting), useValue: settingRepository },
        { provide: getRepositoryToken(MonthlyExpenseItem), useValue: expenseRepository },
        { provide: DividendHistoryCalculator, useValue: dividendHistoryCalculator },
        ...accountProviders(accounts),
      ],
    }).compile();
    return moduleRef.get(TaxReserveService);
  };

  beforeEach(() => {
    vi.resetAllMocks();
    expenseRepository.find.mockResolvedValue([]);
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
      expenses: [],
      result: null,
      financialIncome: {
        krwAmount: '0',
        threshold: '20000000',
        exceeds: false,
        missingExchangeRate: false,
      },
    });
    expect(settingRepository.findOneBy).toHaveBeenCalledWith({ id: 1 });
  });

  it('저장된 설정·지출을 원 단위로 돌려주고 그 해 결과를 계산한다', async () => {
    settingRepository.findOneBy.mockResolvedValue(SETTING_ROW);
    expenseRepository.find.mockResolvedValue([
      { id: 3, userId: 1, name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000.000000', sortOrder: 0 },
    ]);
    const service = await build();

    const response = await service.getTaxReserve(USER, { year: 2025 });

    expect(expenseRepository.find).toHaveBeenCalledWith({
      where: { userId: 1 },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    expect(response.setting).toMatchObject({
      monthlyAmount: '7000000',
      previousYearRevenue: '84000000',
      bookExpenses: '0',
      previousYearTax: null,
    });
    expect(response.expenses).toEqual([
      { name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '2000000', sortOrder: 0 },
    ]);
    expect(response.result).toMatchObject({
      monthlyReserve: '858452',
      monthlyExpenses: '2000000',
      monthlyRemaining: '4141548',
    });
    expect(response.year).toBe(2025);
  });

  it('계약 기간과 겹치지 않는 연도는 result null', async () => {
    settingRepository.findOneBy.mockResolvedValue(SETTING_ROW);
    const service = await build();

    expect((await service.getTaxReserve(USER, { year: 2024 })).result).toBeNull();
  });

  it('PUT은 설정을 저장하고 지출 목록을 지운 뒤 배열 순서대로 다시 넣는다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;
    const input: UpdateTaxReserveRequest = {
      ...fields,
      monthlyAmount: '7000000',
      previousYearRevenue: '84000000',
      bookExpenses: '0',
      yellowUmbrella: '0',
      otherDeductions: '0',
      pensionSavings: '0',
      irpContribution: '0',
      otherTaxCredits: '0',
      occupation: 'DEVELOPER',
      expenses: [
        { name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000' },
        { name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '800000' },
      ],
    };

    await service.updateTaxReserve(USER, input);

    const { expenses: _expenses, ...setting } = input;
    expect(settingRepository.save).toHaveBeenCalledWith({ id: 1, ...setting });
    expect(expenseRepository.delete).toHaveBeenCalledWith({ userId: 1 });
    expect(expenseRepository.insert).toHaveBeenCalledWith([
      { userId: 1, name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '200000', sortOrder: 0 },
      { userId: 1, name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '800000', sortOrder: 1 },
    ]);
    expect(expenseRepository.delete.mock.invocationCallOrder[0]).toBeLessThan(
      expenseRepository.insert.mock.invocationCallOrder[0],
    );
  });

  it('PUT에 지출이 없으면 지우기만 한다', async () => {
    settingRepository.findOneBy.mockResolvedValue(null);
    const service = await build();
    const { id: _id, ...fields } = SETTING_ROW;

    await service.updateTaxReserve(USER, { ...fields, expenses: [] });

    expect(expenseRepository.delete).toHaveBeenCalledWith({ userId: 1 });
    expect(expenseRepository.insert).not.toHaveBeenCalled();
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
