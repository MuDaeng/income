import { MonthlyExpenseKind } from '@app/common';
import {
  type ExpenseSummaryRow,
  fillItems,
  summarizeMonths,
} from '../../src/expense/expense-summary.js';

const row = (overrides: Partial<ExpenseSummaryRow>): ExpenseSummaryRow => ({
  occurredAt: '2025-01-10T12:00:00',
  category: '식비',
  subcategory: '카페',
  amount: '1000.000000',
  kind: MonthlyExpenseKind.LIVING,
  ...overrides,
});

describe('summarizeMonths', () => {
  it('거래가 있는 달만 월 오름차순, 환불은 빼고 종류별 합계는 여섯 종류 모두', () => {
    const months = summarizeMonths([
      row({ occurredAt: '2025-03-01T00:00:00', amount: '500' }),
      row({ occurredAt: '2025-01-10T12:00:00', amount: '3000' }),
      row({ occurredAt: '2025-01-11T12:00:00', amount: '-1000' }),
      row({ occurredAt: '2025-01-31T23:59:59', amount: '700000', kind: MonthlyExpenseKind.FIXED }),
    ]);
    expect(months).toEqual([
      {
        month: '2025-01',
        total: '702000',
        byKind: {
          NATIONAL_PENSION: '0',
          HEALTH_INSURANCE: '0',
          LIVING: '2000',
          UTILITY: '0',
          FIXED: '700000',
          OTHER: '0',
        },
      },
      {
        month: '2025-03',
        total: '500',
        byKind: {
          NATIONAL_PENSION: '0',
          HEALTH_INSURANCE: '0',
          LIVING: '500',
          UTILITY: '0',
          FIXED: '0',
          OTHER: '0',
        },
      },
    ]);
  });
});

describe('fillItems', () => {
  it('고정 종류는 소분류별, 국민연금·건강보험·생활비는 종류 이름, OTHER는 빼고 월평균은 버림', () => {
    const rows = [
      row({ kind: MonthlyExpenseKind.LIVING, amount: '100000' }),
      row({ kind: MonthlyExpenseKind.LIVING, subcategory: '편의점', amount: '200001' }),
      row({ kind: MonthlyExpenseKind.FIXED, category: '주거/통신', subcategory: '월세', amount: '1500000' }),
      row({ kind: MonthlyExpenseKind.FIXED, category: '주거/통신', subcategory: '휴대폰', amount: '150000' }),
      row({ kind: MonthlyExpenseKind.FIXED, category: '온라인쇼핑', subcategory: '미분류', amount: '30000' }),
      row({ kind: MonthlyExpenseKind.FIXED, category: '금융', subcategory: null, amount: '30000' }),
      row({ kind: MonthlyExpenseKind.UTILITY, category: '주거/통신', subcategory: '전기세', amount: '90000' }),
      row({ kind: MonthlyExpenseKind.HEALTH_INSURANCE, category: '금융', subcategory: '보험', amount: '600000' }),
      row({ kind: MonthlyExpenseKind.NATIONAL_PENSION, category: '금융', subcategory: '보험', amount: '900000' }),
      row({ kind: MonthlyExpenseKind.OTHER, amount: '5000000' }),
    ];

    expect(fillItems(rows, 3)).toEqual([
      { name: '국민연금', kind: MonthlyExpenseKind.NATIONAL_PENSION, monthlyAmount: '300000' },
      { name: '건강보험', kind: MonthlyExpenseKind.HEALTH_INSURANCE, monthlyAmount: '200000' },
      { name: '전기세', kind: MonthlyExpenseKind.UTILITY, monthlyAmount: '30000' },
      { name: '월세', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '500000' },
      { name: '휴대폰', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '50000' },
      { name: '금융', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '10000' },
      { name: '온라인쇼핑', kind: MonthlyExpenseKind.FIXED, monthlyAmount: '10000' },
      { name: '생활비', kind: MonthlyExpenseKind.LIVING, monthlyAmount: '100000' },
    ]);
  });

  it('환불로 0 이하가 된 항목은 뺀다', () => {
    const rows = [
      row({ kind: MonthlyExpenseKind.FIXED, subcategory: '구독', amount: '10000' }),
      row({ kind: MonthlyExpenseKind.FIXED, subcategory: '구독', amount: '-10000' }),
      row({ kind: MonthlyExpenseKind.FIXED, subcategory: '보험', amount: '2' }),
    ];
    expect(fillItems(rows, 3)).toEqual([]);
  });

  it('이름은 50자로 자른다', () => {
    const name = '가'.repeat(60);
    expect(fillItems([row({ kind: MonthlyExpenseKind.FIXED, subcategory: name })], 1)).toEqual([
      { name: '가'.repeat(50), kind: MonthlyExpenseKind.FIXED, monthlyAmount: '1000' },
    ]);
  });

  it('거래가 없으면 빈 목록', () => {
    expect(fillItems([], 0)).toEqual([]);
  });
});
