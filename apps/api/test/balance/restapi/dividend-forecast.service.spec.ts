import { NotFoundException } from '@nestjs/common';
import { Currency, type Security } from '@app/common';
import type {
  DividendForecastCalculator,
  ForecastDividend,
} from '../../../src/balance/dividend-forecast.calculator.js';
import { DividendForecastService } from '../../../src/balance/restapi/dividend-forecast.service.js';

const SECURITY = { id: 'KR7476800008', symbol: '476800', name: '리츠', currency: Currency.KRW } as Security;
const USER = { id: 1, rules: [] };

const item = (
  type: ForecastDividend['type'],
  paymentDate: string,
  krwAmount: string | null,
  afterTaxKrwAmount: string | null,
): ForecastDividend => ({
  security: SECURITY,
  type,
  paymentDate,
  exDividendDate: null,
  dividendPerShare: '10',
  quantity: '1',
  krwAmount,
  afterTaxKrwAmount,
  accounts: [],
});

describe('DividendForecastService.getDividendForecast', () => {
  const calculate = vi.fn<DividendForecastCalculator['calculate']>();
  const service = new DividendForecastService({
    calculate,
  } as unknown as DividendForecastCalculator);

  beforeEach(() => {
    calculate.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    // 한국 시간 2026-12-28
    vi.setSystemTime(new Date('2026-12-27T16:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('이번 달부터 12개월을 모두 채우고, 13번째 달 앞부분 지급분은 마지막 달에 넣는다', async () => {
    calculate.mockResolvedValue({
      items: [
        item('CONFIRMED', '2026-12-28', '1000', '846'),
        item('ESTIMATED', '2027-11-15', '2000', '1692'),
        item('ESTIMATED', '2027-12-15', '3000', '2538'),
      ],
      excluded: [{ security: SECURITY, reason: 'UNKNOWN_CYCLE' }],
    });

    const result = await service.getDividendForecast(USER, { accountId: 2 });

    expect(calculate).toHaveBeenCalledWith(USER, {
      today: '2026-12-28',
      to: '2027-12-27',
      accountId: 2,
    });
    expect(result).toMatchObject({
      from: '2026-12',
      to: '2027-11',
      fromDate: '2026-12-28',
      toDate: '2027-12-27',
      total: {
        confirmedKrwAmount: '1000',
        estimatedKrwAmount: '5000',
        krwAmount: '6000',
        afterTaxKrwAmount: '5076',
      },
      afterTaxMonthlyAverage: '423',
      excludedSecurities: [
        { securityId: SECURITY.id, symbol: '476800', name: '리츠', reason: 'UNKNOWN_CYCLE' },
      ],
    });
    expect(result.months).toHaveLength(12);
    expect(result.months[1]).toEqual({
      month: '2027-01',
      confirmedKrwAmount: '0',
      estimatedKrwAmount: '0',
      krwAmount: '0',
      afterTaxKrwAmount: '0',
      items: [],
    });
    expect(result.months[11]).toMatchObject({ month: '2027-11', krwAmount: '5000' });
    expect(result.months[11].items.map((i) => i.paymentDate)).toEqual(['2027-11-15', '2027-12-15']);
    expect(result.months[0].items).toEqual([
      {
        securityId: SECURITY.id,
        symbol: '476800',
        name: '리츠',
        currency: Currency.KRW,
        type: 'CONFIRMED',
        paymentDate: '2026-12-28',
        exDividendDate: null,
        dividendPerShare: '10',
        quantity: '1',
        krwAmount: '1000',
        afterTaxKrwAmount: '846',
      },
    ]);
  });

  it('USD 환율이 없으면 404', async () => {
    calculate.mockResolvedValue({
      items: [item('ESTIMATED', '2027-01-15', null, null)],
      excluded: [],
    });
    await expect(service.getDividendForecast(USER, {})).rejects.toBeInstanceOf(NotFoundException);
  });
});
