import { Currency, DividendType, Security } from '@app/common';
import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { MassiveClient } from '../../src/client/massive/massive.client.js';
import type { MassiveAggregateBar, MassiveDividend } from '../../src/client/massive/massive.types.js';
import type { DividendWriter } from '../../src/security/dividend.writer.js';
import { UsDividendFetcher } from '../../src/security/us-dividend.fetcher.js';

const dividend = (overrides: Partial<MassiveDividend>): MassiveDividend => ({
  id: 'E1',
  ticker: 'BACpP',
  cash_amount: 0.2578125,
  currency: 'USD',
  record_date: '2026-10-15',
  ex_dividend_date: '2026-10-15',
  pay_date: '2026-11-02',
  ...overrides,
});

describe('UsDividendFetcher.importFromMassive', () => {
  const saveCollected = vi.fn<DividendWriter['saveCollected']>();
  const find = vi.fn();
  const getDividends = vi.fn<MassiveClient['getDividends']>();
  const getDailyForexBars = vi.fn<MassiveClient['getDailyForexBars']>();
  let service: UsDividendFetcher;

  beforeEach(() => {
    vi.resetAllMocks();
    find.mockResolvedValue([
      { id: 'US0378331005', symbol: 'AAPL' },
      { id: 'US0605056821', symbol: 'BAC-P' },
    ]);
    getDividends.mockResolvedValue([]);
    saveCollected.mockResolvedValue(0);
    service = new UsDividendFetcher(
      { find } as unknown as Repository<Security>,
      { getDividends, getDailyForexBars } as unknown as MassiveClient,
      { saveCollected } as unknown as DividendWriter,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('티커 없이 전 종목을 한 번에 받아, USD 종목과 티커로 맞춘 현금배당만 6자리 버림으로 저장한다', async () => {
    getDividends.mockResolvedValue([
      dividend({}),
      // 기준일이 없으면 배당락일을 noticeDate로
      dividend({ record_date: undefined, ex_dividend_date: '2026-07-15', pay_date: '2026-08-01' }),
      // 배당락일이 없으면 기준일을 배당락일로
      dividend({ ex_dividend_date: undefined, record_date: '2026-04-15', pay_date: '2026-05-01' }),
      // 지급일 미정 → null로 넘긴다 (저장은 DividendWriter가 거른다)
      dividend({ pay_date: undefined }),
      // 금액 0 → 건너뜀
      dividend({ cash_amount: 0, pay_date: '2026-12-01' }),
      // security에 없는 티커 → 건너뜀
      dividend({ ticker: 'ZZZZ' }),
      dividend({ ticker: 'AAPL', cash_amount: 0.26, record_date: '2026-11-10', ex_dividend_date: '2026-11-10', pay_date: '2026-11-13' }),
    ]);

    saveCollected.mockResolvedValue(4);

    const result = await service.importFromMassive({ from: '2026-11-05', to: '2027-11-12' });

    expect(find).toHaveBeenCalledWith({
      select: { id: true, symbol: true },
      where: { currency: Currency.USD },
    });
    expect(getDividends).toHaveBeenCalledWith(null, '2026-11-05', '2027-11-12');
    expect(saveCollected).toHaveBeenCalledWith(
      [
        {
          id: 'US0605056821',
          paymentDate: '2026-11-02',
          noticeDate: '2026-10-15',
          exDividendDate: '2026-10-15',
          amount: '0.257812',
          type: DividendType.MONEY,
          special: false,
          sequence: 1,
        },
        expect.objectContaining({ paymentDate: '2026-08-01', noticeDate: '2026-07-15', exDividendDate: '2026-07-15' }),
        expect.objectContaining({ paymentDate: '2026-05-01', noticeDate: '2026-04-15', exDividendDate: '2026-04-15' }),
        expect.objectContaining({ paymentDate: null, noticeDate: '2026-10-15' }),
        expect.objectContaining({ id: 'US0378331005', paymentDate: '2026-11-13', amount: '0.260000' }),
      ],
      { column: 'exDividendDate', from: '2026-11-05', to: '2027-11-12' },
    );
    expect(result).toEqual({ from: '2026-11-05', to: '2027-11-12', fetched: 7, saved: 4, skipped: 3, unconverted: 0 });
  });

  it.each([
    ['special', true],
    ['supplemental', true],
    ['recurring', false],
    ['irregular', false],
    [undefined, false],
  ])('distribution_type이 %s면 special = %s', async (distribution_type, special) => {
    getDividends.mockResolvedValue([dividend({ distribution_type })]);

    await service.importFromMassive({ from: '2026-11-05', to: '2027-11-12' });

    expect(saveCollected).toHaveBeenCalledWith([expect.objectContaining({ special })], expect.anything());
  });

  describe('다른 통화로 발표한 배당', () => {
    const bar = (date: string, c: number) => ({ t: Date.parse(`${date}T00:00:00Z`), c }) as MassiveAggregateBar;
    const cad = (pay_date: string | undefined, cash_amount = 1) =>
      dividend({ ticker: 'AAPL', currency: 'CAD', cash_amount, pay_date });
    const run = async () => {
      const result = await service.importFromMassive({ from: '2026-11-05', to: '2027-11-12' });
      return { result, amounts: saveCollected.mock.calls[0][0].map(({ amount }) => amount) };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-29T03:00:00Z'));
    });

    it('지급일(휴장이면 그 전) 환율로 환산하고, 지급 전이면 최근 환율, 첫 환율보다 앞이면 첫 환율을 쓴다', async () => {
      getDailyForexBars.mockResolvedValue([bar('2026-11-06', 0.7), bar('2026-11-13', 0.71), bar('2026-11-27', 0.72)]);
      getDividends.mockResolvedValue([
        cad('2026-11-13'),
        cad('2026-11-15'),
        cad('2027-01-29', 1.16),
        cad('2026-11-05'),
        dividend({ cash_amount: 0.5 }),
      ]);

      const { result, amounts } = await run();

      expect(getDailyForexBars.mock.calls).toEqual([['C:CADUSD', '2026-11-05', '2026-11-29']]);
      expect(amounts).toEqual(['0.710000', '0.710000', '0.835200', '0.700000', '0.500000']);
      expect(result.unconverted).toBe(0);
    });

    it('환율을 받지 못한 통화의 배당만 건너뛰고 나머지는 저장한다', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      getDailyForexBars.mockImplementation((ticker) =>
        ticker === 'C:CADUSD' ? Promise.reject(new Error('502')) : Promise.resolve(ticker === 'C:EURUSD' ? [bar('2026-11-06', 1.1)] : []),
      );
      getDividends.mockResolvedValue([
        cad('2026-11-13'),
        dividend({ currency: 'EUR', cash_amount: 0.9 }),
        dividend({ currency: 'CHF', cash_amount: 0.28 }),
        dividend({ cash_amount: 0.5, pay_date: '2026-12-01' }),
      ]);

      const { result, amounts } = await run();

      expect(amounts).toEqual(['0.990000', '0.500000']);
      expect(result.unconverted).toBe(2);
    });
  });

  describe('한날 지급되는 배당', () => {
    const saved = async (dividends: MassiveDividend[]) => {
      getDividends.mockResolvedValue(dividends);
      await service.importFromMassive({ from: '2026-11-05', to: '2027-11-12' });
      return saveCollected.mock.calls[0][0].map(({ amount, special, noticeDate, sequence }) => ({ amount, special, noticeDate, sequence }));
    };
    const regular = dividend({ cash_amount: 0.5, distribution_type: 'recurring' });

    it('기준일이 같으면 정기 배당부터 금액이 작은 순으로 번호를 붙이고, 응답 순서가 달라도 같다', async () => {
      const extra = dividend({ id: 'E2', cash_amount: 0.1, distribution_type: 'special' });
      const variable = dividend({ id: 'E3', cash_amount: 0.9, distribution_type: 'irregular' });
      const expected = [
        { amount: '0.500000', special: false, noticeDate: '2026-10-15', sequence: 1 },
        { amount: '0.900000', special: false, noticeDate: '2026-10-15', sequence: 2 },
        { amount: '0.100000', special: true, noticeDate: '2026-10-15', sequence: 3 },
      ];

      await expect(saved([extra, variable, regular])).resolves.toEqual(expected);
      saveCollected.mockClear();
      await expect(saved([regular, extra, variable])).resolves.toEqual(expected);
    });

    it('기준일이 다르면 저마다 1번이다', async () => {
      const other = dividend({ id: 'E2', cash_amount: 0.5, record_date: '2026-09-15', ex_dividend_date: '2026-09-15', distribution_type: 'recurring' });

      expect((await saved([regular, other])).map(({ sequence }) => sequence)).toEqual([1, 1]);
    });

    it('id만 다른 같은 배당은 하나만, 금액이 같아도 종류가 다르면 둘 다 저장한다', async () => {
      const repeated = { ...regular, id: 'E2' };
      const variable = { ...regular, id: 'E3', distribution_type: 'irregular' };

      await expect(saved([regular, repeated, variable])).resolves.toHaveLength(2);
    });
  });

  it('기간을 생략하면 오늘(UTC) − 2년 ~ 오늘 + 1년, 받은 게 없으면 0건', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T03:00:00Z'));

    await expect(service.importFromMassive()).resolves.toEqual({
      from: '2024-11-29',
      to: '2027-11-29',
      fetched: 0,
      saved: 0,
      skipped: 0,
      unconverted: 0,
    });
    expect(getDailyForexBars).not.toHaveBeenCalled();
    expect(getDividends).toHaveBeenCalledWith(null, '2024-11-29', '2027-11-29');
  });
});
