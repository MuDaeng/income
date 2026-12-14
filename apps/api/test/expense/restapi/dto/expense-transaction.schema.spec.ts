import { MonthlyExpenseKind } from '@app/common';
import {
  expenseTransactionListQuerySchema,
  importExpenseTransactionsSchema,
  MAX_IMPORT_TRANSACTIONS,
} from '../../../../src/expense/restapi/dto/expense-transaction.schema.js';

const transaction = {
  occurredAt: '2025-03-05T12:30:00',
  category: '식비',
  subcategory: '카페',
  content: '스타벅스',
  amount: '4500',
  paymentMethod: '신한카드',
  kind: 'LIVING',
};

const body = (transactions: unknown[] = [transaction]) => ({
  from: '2025-01-01',
  to: '2025-12-31',
  transactions,
});

const withTransaction = (override: Record<string, unknown>) =>
  body([{ ...transaction, ...override }]);

describe('importExpenseTransactionsSchema', () => {
  it('거래를 받고 빈 소분류는 null로 바꾼다', () => {
    const parsed = importExpenseTransactionsSchema.parse(
      body([transaction, { ...transaction, subcategory: ' ', amount: '-4500' }]),
    );
    expect(parsed.transactions).toEqual([
      { ...transaction, kind: MonthlyExpenseKind.LIVING },
      { ...transaction, subcategory: null, amount: '-4500', kind: MonthlyExpenseKind.LIVING },
    ]);
  });

  it('빈 목록과 기간 양 끝 날짜를 받는다', () => {
    expect(importExpenseTransactionsSchema.safeParse(body([])).success).toBe(true);
    expect(
      importExpenseTransactionsSchema.safeParse(
        body([
          { ...transaction, occurredAt: '2025-01-01T00:00:00' },
          { ...transaction, occurredAt: '2025-12-31T23:59:59' },
        ]),
      ).success,
    ).toBe(true);
  });

  it('기간 밖 날짜는 그 거래의 occurredAt 오류', () => {
    const result = importExpenseTransactionsSchema.safeParse(
      body([transaction, { ...transaction, occurredAt: '2026-01-01T00:00:00' }]),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['transactions', 1, 'occurredAt'],
    ]);
  });

  it.each([
    ['0원', withTransaction({ amount: '0' })],
    ['-0원', withTransaction({ amount: '-0' })],
    ['소수 금액', withTransaction({ amount: '4500.5' })],
    ['앞자리 0', withTransaction({ amount: '04500' })],
    ['숫자 금액', withTransaction({ amount: 4500 })],
    ['잘못된 kind', withTransaction({ kind: 'FOOD' })],
    ['오프셋 있는 일시', withTransaction({ occurredAt: '2025-03-05T12:30:00Z' })],
    ['초 없는 일시', withTransaction({ occurredAt: '2025-03-05T12:30' })],
    ['없는 날짜', withTransaction({ occurredAt: '2025-02-30T12:30:00' })],
    ['빈 대분류', withTransaction({ category: ' ' })],
    ['긴 대분류', withTransaction({ category: 'a'.repeat(51) })],
    ['긴 소분류', withTransaction({ subcategory: 'a'.repeat(51) })],
    ['긴 내용', withTransaction({ content: 'a'.repeat(201) })],
    ['긴 결제수단', withTransaction({ paymentMethod: 'a'.repeat(101) })],
    ['from > to', { ...body(), from: '2026-01-01' }],
    ['to 생략', { ...body(), to: undefined }],
    ['상한 초과', body(Array.from({ length: MAX_IMPORT_TRANSACTIONS + 1 }, () => transaction))],
  ])('%s는 거절한다', (_, input) => {
    expect(importExpenseTransactionsSchema.safeParse(input).success).toBe(false);
  });

  it('상한 개수까지는 받는다', () => {
    expect(
      importExpenseTransactionsSchema.safeParse(
        body(Array.from({ length: MAX_IMPORT_TRANSACTIONS }, () => transaction)),
      ).success,
    ).toBe(true);
  });
});

describe('expenseTransactionListQuerySchema', () => {
  it('쿼리 문자열을 숫자로 바꾸고 month·kind는 선택', () => {
    expect(expenseTransactionListQuerySchema.parse({ year: '2025', month: '03', kind: 'FIXED' })).toEqual({
      year: 2025,
      month: 3,
      kind: MonthlyExpenseKind.FIXED,
    });
    expect(expenseTransactionListQuerySchema.parse({ year: '2025' })).toEqual({ year: 2025 });
  });

  it.each([{}, { year: '2025', month: '13' }, { year: '2025', kind: 'FOOD' }])(
    '%o는 거절한다',
    (query) => {
      expect(expenseTransactionListQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});
