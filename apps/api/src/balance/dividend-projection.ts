import { Decimal } from 'decimal.js';
import { addDays, addMonths, daysBetween, lastDayOfMonth } from '@app/common';
import { sumDecimals } from './money.js';

/** 지급 기록 한 회차. perShare는 모든 회차가 같은 날짜의 주식 수 기준이어야 한다 */
export type DividendPayment = {
  paymentDate: string;
  noticeDate: string;
  exDividendDate: string | null;
  perShare: Decimal;
};

/** 추정하지 않은 이유. UNKNOWN_CYCLE: 회차가 1번뿐이라 주기를 모름, PAYMENT_STOPPED: 주기의 2배 넘게 지급 없음 */
export type ProjectionExclusion = 'UNKNOWN_CYCLE' | 'PAYMENT_STOPPED';

export type DividendProjection = {
  payments: DividendPayment[];
  excludedReason: ProjectionExclusion | null;
};

/** 지급 주기로 인정하는 연간 횟수 (연·반기·4개월·분기·격월·월·주) */
const REGULAR_COUNTS = [1, 2, 3, 4, 6, 12, 52];
const YEAR_DAYS = 365;
/** 같은 주기의 지급일이 해마다 이만큼 달라도 같은 회차로 본다 */
const SAME_PAYMENT_DAYS = 45;
/** 지난해 같은 회차와 지급일이 이보다 다르면 지급월이 바뀐 것으로 본다 */
const SCHEDULE_SHIFT_DAYS = 15;

/** 최근 금액을 볼 때 쓰는 회차 수 */
const RECENT_PAYMENTS = 5;

/** 예상 기간의 시작 = 이번 달 1일 */
export const forecastStart = (today: string): string =>
  `${today.slice(0, 7)}-01`;

/** 예상 기간의 끝 = 11개월 뒤 달의 말일. forecastStart부터 이 날까지가 달력으로 12개월 */
export const forecastEnd = (today: string): string =>
  lastDayOfMonth(addMonths(forecastStart(today), 11));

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
const countPerYear = (dates: string[]): number | null => {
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

const median = (values: Decimal[]): Decimal => {
  const sorted = values.toSorted((a, b) => a.comparedTo(b));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : sumDecimals([sorted[middle - 1], sorted[middle]]).dividedBy(2);
};

/** 줄곧 같거나 한 방향으로만 바뀌었는지 */
const isMonotonic = (values: Decimal[]): boolean =>
  values.every((value, i) => i === 0 || value.gte(values[i - 1])) ||
  values.every((value, i) => i === 0 || value.lte(values[i - 1]));

/**
 * index번째(0부터) 추정 회차의 주당 배당.
 * - 월배당 이상, 또는 1년치 기록이 없음: 최근 5회(RECENT_PAYMENTS)의 중앙값. 매달 달라지는 금액과 한 번 튄 금액에
 *   흔들리지 않고, 분배금 수준이 바뀌면 세 번 만에 따라간다
 * - 그 밖: 지난해 같은 회차 (결산배당만 큰 종목처럼 회차마다 금액이 다르다). 다만 최근 1년이 줄곧 같거나 한 방향으로만
 *   바뀌었으면 회차별 차이가 아니라 인상·인하이므로 최근 회차
 */
const projectedPerShare = (
  known: DividendPayment[],
  count: number,
  index: number,
): Decimal => {
  const amounts = known.map(({ perShare }) => perShare);
  if (REGULAR_COUNTS.includes(count) && (count >= 12 || known.length < count)) {
    return median(amounts.slice(-RECENT_PAYMENTS));
  }
  return isMonotonic(amounts.slice(-count - 1))
    ? amounts.at(-1)!
    : amounts[known.length - count + (index % count)];
};

/** last에서 주기를 step번 더한 지급일. 말일 지급은 짧은 달을 지나도 말일을 유지한다 */
const nextDate = (dates: string[], count: number, step: number): string => {
  const last = dates.at(-1)!;
  if (count === 52) {
    return addDays(last, 7 * step);
  }
  const months = (12 / count) * step;
  return last === lastDayOfMonth(last)
    ? addMonths(
        last,
        months,
        Math.max(...dates.slice(-count).map((date) => Number(date.slice(8)))),
      )
    : addMonths(last, months);
};

/**
 * 지급 기록(지급일 오름차순, 공시된 지급 예정 포함, 특별배당 제외)으로 today 다음 날부터 forecastEnd까지의
 * 아직 공시되지 않은 회차를 추정한다.
 * - 횟수: 연간 횟수 − 이번 달 1일부터의 기록(이번 달 지급분 + 공시분). 날짜가 며칠씩 달라져도 달력 12개월에
 *   월배당은 모두 합해 12번, 분기배당은 4번이 된다
 * - 지급일: 지난해 같은 회차의 날짜. 지급월이 바뀌었거나 1년치 기록이 없으면 마지막 지급일에서 주기만큼씩.
 *   배당락일·기준일은 근거 회차의 지급일과의 간격을 유지한다
 * - 예상일이 지났는데 공시가 없으면 주기의 절반(최대 45일)까지는 내일 지급되는 것으로, 더 지났으면 건너뛴 회차로 본다
 * - 주기로 볼 수 없는 횟수(연 5·7번 등)면 지난 1년 지급을 1년 뒤로 옮긴다
 */
export const projectDividends = (
  known: DividendPayment[],
  today: string,
): DividendProjection => {
  if (known.length === 0) {
    return { payments: [], excludedReason: null };
  }
  const dates = known.map(({ paymentDate }) => paymentDate);
  const count = countPerYear(dates);
  if (count === null) {
    return { payments: [], excludedReason: 'UNKNOWN_CYCLE' };
  }
  const regular = REGULAR_COUNTS.includes(count);
  const last = known.at(-1)!;
  const cycleDays = regular
    ? YEAR_DAYS / count
    : Math.max(
        ...dates
          .slice(-count)
          .map((date) => daysBetween(dates[dates.indexOf(date) - 1], date)),
      );
  if (daysBetween(last.paymentDate, today) > cycleDays * 2) {
    return { payments: [], excludedReason: 'PAYMENT_STOPPED' };
  }

  const counterpart = dates.at(-1 - count);
  const sameSchedule =
    known.length >= count &&
    (!regular ||
      counterpart === undefined ||
      Math.abs(daysBetween(addMonths(counterpart, 12), last.paymentDate)) <=
        SCHEDULE_SHIFT_DAYS);
  const lateDays = regular ? Math.min(SAME_PAYMENT_DAYS, cycleDays / 2) : 0;
  const end = forecastEnd(today);
  const tomorrow = addDays(today, 1);
  const remaining =
    count - dates.filter((date) => date >= forecastStart(today)).length;

  const payments: DividendPayment[] = [];
  for (let index = 0; payments.length < remaining; index += 1) {
    const source = sameSchedule
      ? known[known.length - count + (index % count)]
      : last;
    const expected = sameSchedule
      ? addMonths(source.paymentDate, 12 * (1 + Math.floor(index / count)))
      : nextDate(dates, count, index + 1);
    if (daysBetween(expected, today) > lateDays) {
      continue;
    }
    // 연간 횟수 안이면 며칠 넘쳐도 이번 12개월의 회차다
    if (expected > end && (!regular || index >= remaining)) {
      break;
    }
    const moveFromSource = (date: string): string =>
      addDays(expected, daysBetween(source.paymentDate, date));
    payments.push({
      paymentDate: expected < tomorrow ? tomorrow : expected > end ? end : expected,
      noticeDate: moveFromSource(source.noticeDate),
      exDividendDate:
        source.exDividendDate && moveFromSource(source.exDividendDate),
      perShare: projectedPerShare(known, count, index),
    });
  }
  return { payments, excludedReason: null };
};
