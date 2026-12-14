import { Decimal } from 'decimal.js';
import { MonthlyExpenseKind, toKrw } from '@app/common';
import { sumDecimals } from '../balance/money.js';
import { EXPENSE_ITEM_NAME_MAX_LENGTH } from '../tax/restapi/dto/tax-reserve.schema.js';
import type {
  ExpenseFillItemDto,
  ExpenseMonthDto,
} from './restapi/dto/expense-transaction.dto.js';

/** 요약에 쓰는 거래 값 (occurredAt은 KST 'YYYY-MM-DDTHH:mm:ss') */
export interface ExpenseSummaryRow {
  occurredAt: string;
  category: string;
  subcategory: string | null;
  amount: string;
  kind: MonthlyExpenseKind;
}

/** 세금 적립 월 지출 채우기에서 항목 순서. OTHER는 넣지 않는다 */
const FILL_KIND_ORDER = [
  MonthlyExpenseKind.NATIONAL_PENSION,
  MonthlyExpenseKind.HEALTH_INSURANCE,
  MonthlyExpenseKind.UTILITY,
  MonthlyExpenseKind.FIXED,
  MonthlyExpenseKind.LIVING,
];

/** 소분류로 구분할 수 없어 종류 이름을 그대로 쓰는 종류 (뱅크샐러드 소분류가 둘 다 '보험') */
const KIND_NAMES: Partial<Record<MonthlyExpenseKind, string>> = {
  [MonthlyExpenseKind.NATIONAL_PENSION]: '국민연금',
  [MonthlyExpenseKind.HEALTH_INSURANCE]: '건강보험',
  [MonthlyExpenseKind.LIVING]: '생활비',
};

/** 뱅크샐러드가 소분류 없는 거래에 넣는 값 */
const UNCLASSIFIED = '미분류';

const groupBy = <T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  return groups;
};

const sumAmounts = (rows: ExpenseSummaryRow[]): Decimal =>
  sumDecimals(rows.map((row) => row.amount));

/** 월별 합계·종류별 합계 (거래가 있는 달만, 월 오름차순) */
export const summarizeMonths = (rows: ExpenseSummaryRow[]): ExpenseMonthDto[] =>
  [...groupBy(rows, (row) => row.occurredAt.slice(0, 7))]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, monthRows]) => ({
      month,
      total: toKrw(sumAmounts(monthRows)),
      byKind: Object.fromEntries(
        Object.values(MonthlyExpenseKind).map((kind) => [
          kind,
          toKrw(sumAmounts(monthRows.filter((row) => row.kind === kind))),
        ]),
      ) as Record<MonthlyExpenseKind, string>,
    }));

/** 채우기 항목 이름: 국민연금·건강보험·생활비는 종류 이름, 나머지는 소분류(없거나 '미분류'면 대분류) */
const fillItemName = (row: ExpenseSummaryRow): string => {
  const name =
    KIND_NAMES[row.kind] ??
    (row.subcategory && row.subcategory !== UNCLASSIFIED
      ? row.subcategory
      : row.category);
  return name.slice(0, EXPENSE_ITEM_NAME_MAX_LENGTH).trim();
};

/**
 * 세금 적립 월 지출 채우기 항목: (종류, 이름)마다 연 합계 ÷ monthCount (원 단위 버림), 0 이하는 뺀다.
 * 순서는 FILL_KIND_ORDER 다음 금액 내림차순 (같으면 이름순)
 */
export const fillItems = (
  rows: ExpenseSummaryRow[],
  monthCount: number,
): ExpenseFillItemDto[] => {
  if (monthCount === 0) {
    return [];
  }
  return FILL_KIND_ORDER.flatMap((kind) =>
    [...groupBy(rows.filter((row) => row.kind === kind), fillItemName)]
      .map(([name, groupRows]) => ({
        name,
        kind,
        monthlyAmount: toKrw(sumAmounts(groupRows).div(monthCount)),
      }))
      .filter((item) => new Decimal(item.monthlyAmount).gt(0))
      .sort(
        (a, b) =>
          new Decimal(b.monthlyAmount).cmp(a.monthlyAmount) ||
          a.name.localeCompare(b.name),
      ),
  );
};
