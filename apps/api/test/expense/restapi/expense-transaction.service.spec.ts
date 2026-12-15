import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FindOperator } from 'typeorm';
import {
  ExpenseSource,
  ExpenseTransaction,
  MonthlyExpenseKind,
} from '@app/common';
import { ExpenseTransactionService } from '../../../src/expense/restapi/expense-transaction.service.js';
import type { ExpenseTransactionInput } from '../../../src/expense/restapi/dto/expense-transaction.schema.js';

vi.mock('typeorm-transactional', () => ({
  Transactional: () => () => {},
}));

const ME = { id: 1, rules: [] };
const OTHER_USER = { id: 2, rules: [] };

type Row = Omit<ExpenseTransaction, 'user' | 'createdAt' | 'updatedAt'>;
type Where = Partial<Record<keyof Row, unknown>>;

/** where 값 하나가 맞는지: Between(occurredAt)과 같은 값만 다룬다 */
const matchesValue = (actual: unknown, expected: unknown): boolean => {
  if (expected instanceof FindOperator) {
    const [low, high] = expected.value as unknown as [Date, Date];
    const time = (actual as Date).getTime();
    return expected.type === 'between' && low.getTime() <= time && time <= high.getTime();
  }
  return actual === expected;
};

/** 테스트용 메모리 저장소 (서비스가 쓰는 Repository 메서드만). DB처럼 DECIMAL은 소수 6자리 문자열로 돌려준다 */
const memoryRepository = () => {
  let rows: Row[] = [];
  let nextId = 1;
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, value]) => matchesValue(row[key as keyof Row], value));
  return {
    get rows() {
      return rows;
    },
    insert: vi.fn(async (inserted: Omit<Row, 'id'>[]) => {
      rows.push(
        ...inserted.map((row) => ({ ...row, id: nextId++, amount: `${row.amount}.000000` })),
      );
    }),
    delete: vi.fn(async (where: Where) => {
      const before = rows.length;
      rows = rows.filter((row) => !matches(row, where));
      return { affected: before - rows.length, raw: {} };
    }),
    find: vi.fn(
      async ({ where, order }: { where: Where; order?: { occurredAt: 'DESC'; id: 'DESC' } }) => {
        const found = rows.filter((row) => matches(row, where)).map((row) => ({ ...row }));
        return order
          ? found.sort(
              (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.id - a.id,
            )
          : found;
      },
    ),
    findOneBy: vi.fn(async (where: Where) => rows.find((row) => matches(row, where)) ?? null),
    update: vi.fn(async (where: Where, values: Partial<Row>) => {
      rows.filter((row) => matches(row, where)).forEach((row) => Object.assign(row, values));
    }),
  };
};

const tx = (
  occurredAt: string,
  overrides: Partial<ExpenseTransactionInput> = {},
): ExpenseTransactionInput => ({
  occurredAt,
  category: '식비',
  subcategory: '카페',
  content: '스타벅스',
  amount: '4500',
  paymentMethod: '신한카드',
  kind: MonthlyExpenseKind.LIVING,
  ...overrides,
});

describe('ExpenseTransactionService', () => {
  let repository: ReturnType<typeof memoryRepository>;
  let service: ExpenseTransactionService;

  beforeEach(async () => {
    repository = memoryRepository();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ExpenseTransactionService,
        { provide: getRepositoryToken(ExpenseTransaction), useValue: repository },
      ],
    }).compile();
    service = moduleRef.get(ExpenseTransactionService);
  });

  describe('importTransactions', () => {
    it('KST 일시를 Date로, 출처는 BANKSALAD로 넣는다', async () => {
      const result = await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-01-31',
        transactions: [tx('2025-01-01T00:00:00')],
      });

      expect(result).toEqual({ deletedCount: 0, insertedCount: 1 });
      expect(repository.rows[0]).toMatchObject({
        userId: 1,
        occurredAt: new Date('2024-12-31T15:00:00Z'),
        source: ExpenseSource.BANKSALAD,
      });
    });

    it('겹치는 기간을 다시 올리면 그 기간만 교체해 중복이 없고 기간 밖 거래는 남는다', async () => {
      await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-02-28',
        transactions: [
          tx('2025-01-15T10:00:00', { content: '1월' }),
          tx('2025-02-01T00:00:00', { content: '2월 첫날' }),
          tx('2025-02-28T23:59:59', { content: '2월 말일' }),
        ],
      });

      const result = await service.importTransactions(ME, {
        from: '2025-02-01',
        to: '2025-03-31',
        transactions: [
          tx('2025-02-01T00:00:00', { content: '2월 첫날' }),
          tx('2025-02-28T23:59:59', { content: '2월 말일' }),
          tx('2025-03-10T09:00:00', { content: '3월' }),
        ],
      });

      expect(result).toEqual({ deletedCount: 2, insertedCount: 3 });
      expect(repository.rows.map((row) => row.content).sort()).toEqual(
        ['1월', '2월 말일', '2월 첫날', '3월'].sort(),
      );
    });

    it('같은 파일을 다시 올려도 중복이 생기지 않는다', async () => {
      const input = {
        from: '2025-01-01',
        to: '2025-12-31',
        transactions: [tx('2025-01-15T10:00:00'), tx('2025-06-15T10:00:00')],
      };
      await service.importTransactions(ME, input);
      const result = await service.importTransactions(ME, input);

      expect(result).toEqual({ deletedCount: 2, insertedCount: 2 });
      expect(repository.rows).toHaveLength(2);
    });

    it('다른 사용자의 같은 기간 거래는 지우지 않는다', async () => {
      const input = { from: '2025-01-01', to: '2025-12-31', transactions: [tx('2025-01-15T10:00:00')] };
      await service.importTransactions(OTHER_USER, input);
      const result = await service.importTransactions(ME, input);

      expect(result.deletedCount).toBe(0);
      expect(repository.rows.map((row) => row.userId).sort((a, b) => a - b)).toEqual([1, 2]);
    });

    it('1,000건씩 나눠 넣는다', async () => {
      await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-12-31',
        transactions: Array.from({ length: 2_500 }, () => tx('2025-01-15T10:00:00')),
      });

      expect(repository.insert.mock.calls.map(([rows]) => rows.length)).toEqual([1000, 1000, 500]);
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      await service.importTransactions(ME, {
        from: '2024-12-01',
        to: '2025-12-31',
        transactions: [
          tx('2024-12-31T23:59:59', { content: '작년' }),
          tx('2025-01-01T00:00:00', { content: '새해' }),
          tx('2025-01-20T08:00:00', { content: '월세', kind: MonthlyExpenseKind.FIXED, amount: '700000' }),
          tx('2025-02-01T00:00:00', { content: '2월', amount: '-3000' }),
        ],
      });
      await service.importTransactions(OTHER_USER, {
        from: '2025-01-01',
        to: '2025-01-31',
        transactions: [tx('2025-01-10T00:00:00', { content: '남의 것' })],
      });
    });

    it('그 연도 내 거래만 일시 내림차순, 금액은 원 정수 문자열', async () => {
      const list = await service.list(ME, { year: 2025 });

      expect(list.map((item) => item.content)).toEqual(['2월', '월세', '새해']);
      expect(list[0]).toEqual({
        id: 4,
        occurredAt: '2025-02-01T00:00:00',
        category: '식비',
        subcategory: '카페',
        content: '2월',
        amount: '-3000',
        paymentMethod: '신한카드',
        kind: MonthlyExpenseKind.LIVING,
      });
    });

    it('month·kind로 거른다', async () => {
      expect((await service.list(ME, { year: 2025, month: 1 })).map((item) => item.content)).toEqual([
        '월세',
        '새해',
      ]);
      expect(
        (await service.list(ME, { year: 2025, kind: MonthlyExpenseKind.FIXED })).map((item) => item.content),
      ).toEqual(['월세']);
    });
  });

  describe('updateKind', () => {
    beforeEach(async () => {
      await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-01-31',
        transactions: [tx('2025-01-15T10:00:00')],
      });
    });

    it('내 거래의 종류를 바꾸고 바뀐 거래를 돌려준다', async () => {
      const updated = await service.updateKind(ME, { id: 1 }, { kind: MonthlyExpenseKind.FIXED });

      expect(updated).toMatchObject({ id: 1, kind: MonthlyExpenseKind.FIXED, amount: '4500' });
      expect(repository.rows[0].kind).toBe(MonthlyExpenseKind.FIXED);
    });

    it('남의 거래나 없는 거래는 404, 바꾸지 않는다', async () => {
      await expect(
        service.updateKind(OTHER_USER, { id: 1 }, { kind: MonthlyExpenseKind.FIXED }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.updateKind(ME, { id: 99 }, { kind: MonthlyExpenseKind.FIXED }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.update).not.toHaveBeenCalled();
      expect(repository.rows[0].kind).toBe(MonthlyExpenseKind.LIVING);
    });
  });

  describe('remove', () => {
    beforeEach(async () => {
      await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-01-31',
        transactions: [tx('2025-01-15T10:00:00', { content: '예금' }), tx('2025-01-16T10:00:00')],
      });
    });

    it('내 거래 한 건만 지운다', async () => {
      await expect(service.remove(ME, { id: 1 })).resolves.toBeUndefined();

      expect(repository.rows.map((row) => row.id)).toEqual([2]);
    });

    it('남의 거래나 없는 거래는 404, 지우지 않는다', async () => {
      await expect(service.remove(OTHER_USER, { id: 1 })).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(ME, { id: 99 })).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.rows).toHaveLength(2);
    });

    it('지운 거래도 같은 기간을 다시 import하면 다시 들어온다', async () => {
      await service.remove(ME, { id: 1 });
      await service.importTransactions(ME, {
        from: '2025-01-01',
        to: '2025-01-31',
        transactions: [tx('2025-01-15T10:00:00', { content: '예금' }), tx('2025-01-16T10:00:00')],
      });

      expect(repository.rows.map((row) => row.content)).toContain('예금');
      expect(repository.rows).toHaveLength(2);
    });
  });

  describe('summary', () => {
    it('거래가 있는 달 수로 나눈 월평균, 다른 연도·다른 사용자 거래는 제외', async () => {
      await service.importTransactions(ME, {
        from: '2024-01-01',
        to: '2025-12-31',
        transactions: [
          tx('2024-12-31T23:59:59', { amount: '999999' }),
          tx('2025-01-05T00:00:00', { amount: '100000' }),
          tx('2025-03-05T00:00:00', { amount: '200000' }),
          tx('2025-03-06T00:00:00', { amount: '50000', kind: MonthlyExpenseKind.OTHER }),
        ],
      });
      await service.importTransactions(OTHER_USER, {
        from: '2025-01-01',
        to: '2025-12-31',
        transactions: [tx('2025-05-05T00:00:00', { amount: '777777' })],
      });

      const summary = await service.summary(ME, { year: 2025 });

      expect(summary.year).toBe(2025);
      expect(summary.monthCount).toBe(2);
      expect(summary.months.map(({ month, total }) => ({ month, total }))).toEqual([
        { month: '2025-01', total: '100000' },
        { month: '2025-03', total: '250000' },
      ]);
      expect(summary.fillItems).toEqual([
        { name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '150000' },
      ]);
    });

    it('거래가 없으면 빈 요약', async () => {
      expect(await service.summary(ME, { year: 2025 })).toEqual({
        year: 2025,
        monthCount: 0,
        months: [],
        fillItems: [],
      });
    });
  });
});
