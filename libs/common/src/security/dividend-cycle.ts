import type { Decimal } from 'decimal.js';
import { groupBy } from '../base/collection.js';
import { addMonths, daysBetween } from '../base/iso-date.js';
import { sumDecimals } from '../base/sum-decimals.js';

/** 지급 주기로 인정하는 연간 횟수 (연·반기·4개월·분기·격월·월·주) */
export const REGULAR_COUNTS = [1, 2, 3, 4, 6, 12, 52];
export const YEAR_DAYS = 365;
/** 같은 주기의 지급일이 해마다 이만큼 달라도 같은 회차로 본다 */
export const SAME_PAYMENT_DAYS = 45;
/** 지난해 같은 회차와 지급일이 이보다 다르면 지급월이 바뀐 것으로 본다 */
export const SCHEDULE_SHIFT_DAYS = 15;

/** 평균 지급 간격(일)에 가장 가까운 연간 횟수 */
const nearestCount = (gapDays: number): number =>
  REGULAR_COUNTS.reduce((best, count) =>
    Math.abs(gapDays - YEAR_DAYS / count) < Math.abs(gapDays - YEAR_DAYS / best)
      ? count
      : best,
  );

/**
 * 지급일(오름차순)로 본 연간 지급 횟수. 2번 미만이면 null.
 * 1. 최근 간격 3개가 같은 주기면 그 주기 (분기 → 월배당 전환을 빨리 따라간다)
 * 2. 마지막 지급의 1년 전에 해당하는 회차가 있으면 그 뒤의 횟수 (4·5·8·11월처럼 간격이 고르지 않아도 맞는다)
 * 3. 없으면(이력 1년 미만) 최근 1년에 관찰된 평균 간격
 */
export const countPerYear = (dates: string[]): number | null => {
  if (dates.length < 2) {
    return null;
  }
  const recent = dates
    .slice(-4)
    .flatMap((date, i, list) =>
      i === 0 ? [] : [nearestCount(daysBetween(list[i - 1], date))],
    );
  if (recent.length === 3 && recent.every((count) => count === recent[0])) {
    return recent[0];
  }
  const last = dates.at(-1)!;
  const yearAgo = addMonths(last, -12);
  const distance = (date: string) => Math.abs(daysBetween(date, yearAgo));
  const counterpart = dates
    .slice(0, -1)
    .reduce((best, date) => (distance(date) < distance(best) ? date : best));
  if (distance(counterpart) <= SAME_PAYMENT_DAYS) {
    return dates.length - 1 - dates.indexOf(counterpart);
  }
  const withinYear = dates.filter((date) => date > yearAgo);
  return withinYear.length < 2
    ? 1
    : nearestCount(daysBetween(withinYear[0], last) / (withinYear.length - 1));
};

/**
 * 지급일이 같은 배당을 주당 금액을 더해 한 회차로 합친다 (날짜들은 마지막 것). 한날 나눠 준 배당을 따로 세면 횟수와 주기가
 * 틀어지므로, 회차를 세거나 회차끼리 비교하기 전에 쓴다
 */
export const mergeSamePaymentDate = <
  T extends { paymentDate: string; perShare: Decimal },
>(
  payments: T[],
): T[] =>
  [...groupBy(payments, ({ paymentDate }) => paymentDate).values()].map(
    (same) => ({
      ...same.at(-1)!,
      perShare: sumDecimals(same.map(({ perShare }) => perShare)),
    }),
  );

/** 줄곧 같거나 한 방향으로만 바뀌었는지 */
export const isMonotonic = (values: Decimal[]): boolean =>
  values.every((value, i) => i === 0 || value.gte(values[i - 1])) ||
  values.every((value, i) => i === 0 || value.lte(values[i - 1]));
