import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { DividendType } from '../../src/security/dividend-type.enum.js';
import type { Dividend } from '../../src/security/dividend.entity.js';
import {
  type CollectedDividend,
  type CollectedPeriod,
  DividendWriter,
} from '../../src/security/dividend.writer.js';

vi.mock('typeorm-transactional', () => ({
  Transactional: () => (_: object, __: string, descriptor: PropertyDescriptor) => descriptor,
}));

const PERIOD: CollectedPeriod = { column: 'noticeDate', from: '2025-12-29', to: '2027-12-29' };

const row = (overrides: Partial<CollectedDividend> = {}): CollectedDividend => ({
  id: 'KR1',
  paymentDate: '2027-04-20',
  noticeDate: '2026-12-31',
  exDividendDate: '2026-12-29',
  amount: '361',
  type: DividendType.MONEY,
  ...overrides,
});
const stored = (overrides: Partial<Dividend> = {}) => row(overrides) as Dividend;

describe('DividendWriter.saveCollected', () => {
  const find = vi.fn();
  const update = vi.fn();
  const remove = vi.fn();
  const upsert = vi.fn();
  const writer = new DividendWriter({
    find,
    update,
    delete: remove,
    upsert,
  } as unknown as Repository<Dividend>);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    find.mockResolvedValue([]);
  });

  const expectUntouched = () => {
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  };

  it('지급일이 바뀌면 옛 행을 새 지급일로 옮긴 뒤 upsert한다 (createdAt이 남아 새 공시로 보이지 않는다)', async () => {
    find.mockResolvedValue([stored({ paymentDate: '2027-04-16' })]);

    await expect(writer.saveCollected([row()], PERIOD)).resolves.toBe(1);

    expect(update.mock.calls).toEqual([
      [{ id: 'KR1', paymentDate: '2027-04-16' }, { paymentDate: '2027-04-20' }],
    ]);
    expect(remove).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith([{ ...row(), updatedIp: null }], ['id', 'paymentDate']);
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(upsert.mock.invocationCallOrder[0]);
  });

  it('새 지급일이 이미 저장돼 있으면(예전에 생긴 중복) 옛 행을 지운다', async () => {
    find.mockResolvedValue([stored({ paymentDate: '2027-04-16' }), stored()]);

    await writer.saveCollected([row()], PERIOD);

    expect(remove.mock.calls).toEqual([[{ id: 'KR1', paymentDate: '2027-04-16' }]]);
    expect(update).not.toHaveBeenCalled();
  });

  it('지급일이 두 번 바뀌어 옛 행이 둘이면 먼저 저장한 행을 옮기고 나머지는 지운다', async () => {
    find.mockResolvedValue([
      stored({ paymentDate: '2027-04-10' }),
      stored({ paymentDate: '2027-04-16' }),
    ]);

    await writer.saveCollected([row()], PERIOD);

    expect(update.mock.calls).toEqual([
      [{ id: 'KR1', paymentDate: '2027-04-10' }, { paymentDate: '2027-04-20' }],
    ]);
    expect(remove.mock.calls).toEqual([[{ id: 'KR1', paymentDate: '2027-04-16' }]]);
  });

  it('한 기준일에 두 번 지급하는 배당은 둘 다 응답에 있으면 그대로 둔다', async () => {
    const both = [row({ paymentDate: '2027-02-20' }), row({ paymentDate: '2027-03-20', amount: '10' })];
    find.mockResolvedValue(both);

    await writer.saveCollected(both, PERIOD);

    expectUntouched();
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('두 번 지급 중 하나만 바뀌면 그 행만 옮긴다', async () => {
    find.mockResolvedValue([
      stored({ paymentDate: '2027-02-20' }),
      stored({ paymentDate: '2027-03-20', amount: '10.000000' }),
    ]);

    await writer.saveCollected(
      [row({ paymentDate: '2027-02-20' }), row({ paymentDate: '2027-03-25', amount: '10' })],
      PERIOD,
    );

    expect(update.mock.calls).toEqual([
      [{ id: 'KR1', paymentDate: '2027-03-20' }, { paymentDate: '2027-03-25' }],
    ]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('두 번 지급이 모두 바뀌면 금액이 같은 것끼리, 금액이 같으면 날짜가 가까운 것으로 옮긴다', async () => {
    find.mockResolvedValue([
      stored({ paymentDate: '2027-02-20', amount: '10.000000' }),
      stored({ paymentDate: '2027-03-20', amount: '20.000000' }),
    ]);

    await writer.saveCollected(
      [
        row({ paymentDate: '2027-02-25', amount: '20' }),
        row({ paymentDate: '2027-03-25', amount: '10' }),
        row({ paymentDate: '2027-02-28', amount: '10' }),
      ],
      PERIOD,
    );

    expect(update.mock.calls).toEqual([
      [{ id: 'KR1', paymentDate: '2027-02-20' }, { paymentDate: '2027-02-28' }],
      [{ id: 'KR1', paymentDate: '2027-03-20' }, { paymentDate: '2027-02-25' }],
    ]);
  });

  it.each<[string, Partial<Dividend>]>([
    ['기준일이 다른 배당', { noticeDate: '2026-09-30' }],
    ['종류가 다른 배당', { type: DividendType.STOCK }],
    ['다른 종목', { id: 'KR2' }],
    ['물은 기간보다 앞의 배당', { noticeDate: '2025-12-28' }],
  ])('%s은 응답에 없어도 지우지 않는다', async (_, overrides) => {
    const old = stored({ paymentDate: '2027-04-16', ...overrides });
    find.mockResolvedValue([old]);
    // 기간 밖 행은 같은 기준일이 응답에 있어도 그대로 둔다
    const collected = overrides.noticeDate === '2025-12-28' ? row({ noticeDate: '2025-12-28' }) : row();

    await writer.saveCollected([collected], PERIOD);

    expectUntouched();
  });

  it('배당락일만 바뀌면(휴장일 반영) 같은 행을 덮어쓴다', async () => {
    find.mockResolvedValue([stored({ exDividendDate: '2026-12-30' })]);

    await writer.saveCollected([row()], PERIOD);

    expectUntouched();
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('배당락일과 지급일이 함께 바뀌어도 기준일이 같으면 옮긴다', async () => {
    find.mockResolvedValue([stored({ paymentDate: '2027-04-16', exDividendDate: '2026-12-30' })]);

    await writer.saveCollected([row()], PERIOD);

    expect(update).toHaveBeenCalledTimes(1);
  });

  it('응답이 비었거나 지급일이 모두 미정이면 아무것도 읽거나 바꾸지 않는다', async () => {
    await expect(writer.saveCollected([], PERIOD)).resolves.toBe(0);
    await expect(writer.saveCollected([row({ paymentDate: null })], PERIOD)).resolves.toBe(0);

    expect(find).not.toHaveBeenCalled();
    expectUntouched();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('같은 기준일에 지급일 미정인 배당이 있으면 어느 쪽인지 알 수 없어 옛 행을 남긴다', async () => {
    find.mockResolvedValue([stored({ paymentDate: '2027-04-16' })]);

    await expect(
      writer.saveCollected([row(), row({ paymentDate: null, amount: '10' })], PERIOD),
    ).resolves.toBe(1);

    expectUntouched();
  });

  it('기간을 배당락일로 물었으면(Massive) 저장된 배당락일로 기간을 보고, 배당락일이 없는 행은 남긴다', async () => {
    const period: CollectedPeriod = { ...PERIOD, column: 'exDividendDate' };
    find.mockResolvedValue([
      stored({ paymentDate: '2027-04-10', exDividendDate: null }),
      stored({ paymentDate: '2027-04-12', exDividendDate: '2025-12-01' }),
      stored({ paymentDate: '2027-04-16' }),
    ]);

    await writer.saveCollected([row()], period);

    expect(update.mock.calls).toEqual([
      [{ id: 'KR1', paymentDate: '2027-04-16' }, { paymentDate: '2027-04-20' }],
    ]);
    expect(remove).not.toHaveBeenCalled();
  });
});
