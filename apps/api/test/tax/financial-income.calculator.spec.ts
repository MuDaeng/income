import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AccountType, Currency, SecurityType } from '@app/common';
import { DividendForecastCalculator } from '../../src/balance/dividend-forecast.calculator.js';
import { DividendHistoryCalculator } from '../../src/balance/dividend-history.calculator.js';
import {
  ExpectedDividendBasis,
  FinancialIncomeCalculator,
  FORECAST_TIMEOUT_MS,
} from '../../src/tax/financial-income.calculator.js';
import { HighDividendCompanyReader } from '../../src/security/high-dividend-company.reader.js';
import { SecurityReader } from '../../src/security/security.reader.js';
import { ACCOUNT, accountProviders } from '../balance/account-providers.js';

const USER = { id: 1, rules: [] };
const TODAY = '2026-10-15';

const STOCK_ID = 'KR7005930003';
const ETF_ID = 'KR7069500007';

const paid = (
  krwAmount: string | null,
  currency = Currency.KRW,
  taxFree = false,
  securityId = ETF_ID,
) => ({
  securityId,
  krwAmount,
  currency,
  taxFree,
});
const history = (items: unknown[], scheduled: unknown[] = []) => ({
  months: [{ items }],
  scheduled: { items: scheduled },
});
const forecastItem = (
  currency: Currency,
  accounts: { taxed: boolean; krwAmount: string | null }[],
  type = SecurityType.ETF,
  id = ETF_ID,
) => ({ security: { id, currency, type }, accounts });

const sum = (
  krwAmount: string,
  foreignKrwAmount = '0',
  missingExchangeRate = false,
  domesticStockKrwAmount = '0',
  highDividendKrwAmount = '0',
) => ({
  krwAmount,
  foreignKrwAmount,
  domesticStockKrwAmount,
  highDividendKrwAmount,
  missingExchangeRate,
});

describe('FinancialIncomeCalculator', () => {
  const historyCalculator = { calculate: vi.fn() };
  const forecastCalculator = { calculate: vi.fn() };
  const securityReader = { findByIds: vi.fn() };
  const highDividendCompanyReader = { findSecurityIds: vi.fn() };

  const build = async (accounts = [ACCOUNT]) => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        FinancialIncomeCalculator,
        { provide: DividendHistoryCalculator, useValue: historyCalculator },
        { provide: DividendForecastCalculator, useValue: forecastCalculator },
        { provide: SecurityReader, useValue: securityReader },
        { provide: HighDividendCompanyReader, useValue: highDividendCompanyReader },
        ...accountProviders(accounts),
      ],
    }).compile();
    return moduleRef.get(FinancialIncomeCalculator);
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    historyCalculator.calculate.mockResolvedValue(
      history(
        [paid('1000000'), paid('300000', Currency.USD), paid('9000000', Currency.KRW, true)],
        [paid('50000')],
      ),
    );
    forecastCalculator.calculate.mockResolvedValue({ items: [], excluded: [] });
    highDividendCompanyReader.findSecurityIds.mockResolvedValue(new Set());
    securityReader.findByIds.mockResolvedValue([
      { id: STOCK_ID, currency: Currency.KRW, type: SecurityType.STOCK },
      { id: ETF_ID, currency: Currency.KRW, type: SecurityType.ETF },
      { id: 'US0378331005', currency: Currency.USD, type: SecurityType.STOCK },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('올해: 지급분은 비과세를 빼고, 예상분은 과세 계좌 몫만 더한다. 외부 갱신은 하지 않는다', async () => {
    forecastCalculator.calculate.mockResolvedValue({
      items: [
        forecastItem(Currency.KRW, [
          { taxed: true, krwAmount: '200000' },
          { taxed: false, krwAmount: '700000' },
        ]),
        forecastItem(Currency.USD, [{ taxed: true, krwAmount: '40000' }]),
      ],
      excluded: [],
    });

    const income = await (await build()).calculate(USER, 2026, TODAY);

    expect(income).toEqual({
      received: sum('1300000', '300000'),
      announced: sum('50000'),
      expected: sum('240000', '40000'),
      expectedBasis: ExpectedDividendBasis.FORECAST,
    });
    expect(historyCalculator.calculate.mock.calls).toEqual([
      [USER, { from: '2026-01-01', to: '2026-12-31', accountId: 1 }, undefined, false],
    ]);
    expect(forecastCalculator.calculate.mock.calls).toEqual([
      [USER, { today: TODAY, to: '2026-12-31' }, false],
    ]);
  });

  it('국내 개별주식 배당만 따로 더한다 (ETF·미국 주식·비과세 배당 제외)', async () => {
    historyCalculator.calculate.mockResolvedValue(
      history(
        [
          paid('1000000', Currency.KRW, false, STOCK_ID),
          paid('9000000', Currency.KRW, true, STOCK_ID),
          paid('200000', Currency.KRW, false, ETF_ID),
          paid('300000', Currency.USD, false, 'US0378331005'),
        ],
        [paid('50000', Currency.KRW, false, STOCK_ID)],
      ),
    );
    forecastCalculator.calculate.mockResolvedValue({
      items: [
        forecastItem(
          Currency.KRW,
          [
            { taxed: true, krwAmount: '70000' },
            { taxed: false, krwAmount: '800000' },
          ],
          SecurityType.STOCK,
        ),
        forecastItem(Currency.USD, [{ taxed: true, krwAmount: '40000' }], SecurityType.STOCK),
        forecastItem(Currency.KRW, [{ taxed: true, krwAmount: '6000' }], SecurityType.REIT),
      ],
      excluded: [],
    });

    expect(await (await build()).calculate(USER, 2026, TODAY)).toMatchObject({
      received: sum('1500000', '300000', false, '1000000'),
      announced: sum('50000', '0', false, '50000'),
      expected: sum('116000', '40000', false, '70000'),
    });
  });

  it('그 해 고배당기업으로 지정한 개별주식 배당만 고배당으로 더하고, 비과세 배당은 뺀다', async () => {
    highDividendCompanyReader.findSecurityIds.mockResolvedValue(new Set([STOCK_ID, ETF_ID]));
    historyCalculator.calculate.mockResolvedValue(
      history([
        paid('1000000', Currency.KRW, false, STOCK_ID),
        paid('9000000', Currency.KRW, true, STOCK_ID),
        paid('200000', Currency.KRW, false, ETF_ID),
      ]),
    );
    forecastCalculator.calculate.mockResolvedValue({
      items: [
        forecastItem(Currency.KRW, [{ taxed: true, krwAmount: '70000' }], SecurityType.STOCK, STOCK_ID),
        forecastItem(Currency.KRW, [{ taxed: true, krwAmount: '5000' }], SecurityType.STOCK, 'KR7000660001'),
      ],
      excluded: [],
    });

    expect(await (await build()).calculate(USER, 2026, TODAY)).toMatchObject({
      received: sum('1200000', '0', false, '1000000', '1000000'),
      expected: sum('75000', '0', false, '75000', '70000'),
    });
    expect(highDividendCompanyReader.findSecurityIds).toHaveBeenCalledWith(2026);
  });

  it('ISA 계좌는 배당 내역을 계산하지 않는다', async () => {
    const calculator = await build([{ ...ACCOUNT, accountType: AccountType.ISA }]);

    expect((await calculator.calculate(USER, 2026, TODAY)).received).toEqual(sum('0'));
    expect(historyCalculator.calculate).not.toHaveBeenCalled();
  });

  it('환율이 없는 배당은 합계에서 빼고 표시한다', async () => {
    forecastCalculator.calculate.mockResolvedValue({
      items: [forecastItem(Currency.USD, [{ taxed: true, krwAmount: null }])],
      excluded: [],
    });

    const income = await (await build()).calculate(USER, 2026, TODAY);

    expect(income.expected).toEqual(sum('0', '0', true));
  });

  it('지난 연도는 받은 배당만 쓰고 예상 배당을 계산하지 않는다', async () => {
    historyCalculator.calculate.mockResolvedValue(history([paid('1000000')]));

    const income = await (await build()).calculate(USER, 2025, TODAY);

    expect(income).toMatchObject({
      received: sum('1000000'),
      expected: sum('0'),
      expectedBasis: ExpectedDividendBasis.NONE,
    });
    expect(forecastCalculator.calculate).not.toHaveBeenCalled();
  });

  it('내년은 공시된 지급 예정 배당만 쓴다', async () => {
    historyCalculator.calculate.mockResolvedValue(history([], [paid('50000')]));

    const income = await (await build()).calculate(USER, 2027, TODAY);

    expect(income).toMatchObject({
      received: sum('0'),
      expected: sum('50000'),
      expectedBasis: ExpectedDividendBasis.ANNOUNCED,
    });
    expect(forecastCalculator.calculate).not.toHaveBeenCalled();
  });

  it('예상 배당 계산이 실패하면 공시된 배당으로 대신한다', async () => {
    forecastCalculator.calculate.mockRejectedValue(new Error('환율 없음'));

    const income = await (await build()).calculate(USER, 2026, TODAY);

    expect(income).toMatchObject({
      received: sum('1300000', '300000'),
      expected: sum('50000'),
      expectedBasis: ExpectedDividendBasis.FORECAST_FAILED,
    });
  });

  it('예상 배당 계산이 제한 시간 안에 끝나지 않으면 기다리지 않는다', async () => {
    forecastCalculator.calculate.mockReturnValue(new Promise(() => {}));
    const calculator = await build();
    vi.useFakeTimers();

    const income = calculator.calculate(USER, 2026, TODAY);
    await vi.advanceTimersByTimeAsync(FORECAST_TIMEOUT_MS);

    expect((await income).expectedBasis).toBe(ExpectedDividendBasis.FORECAST_FAILED);
  });
});
