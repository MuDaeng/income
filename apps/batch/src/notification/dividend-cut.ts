import { Decimal } from 'decimal.js';
import {
  addMonths,
  countPerYear,
  daysBetween,
  isMonotonic,
  SCHEDULE_SHIFT_DAYS,
} from '@app/common';

/** 정기 배당 한 회차. perShare는 모든 회차가 같은 날짜의 주식 수 기준이어야 한다 (분할 반영) */
export type DividendRound = { paymentDate: string; perShare: Decimal };

/** 비교 금액의 90% 이하면(10% 이상 줄면) 감소로 본다 */
const CUT_RATIO = '0.9';
/** 연간 횟수가 이보다 많으면(월배당 등) 매번 흔들리는 금액으로 보고 최근 회차들과 비교한다 */
const MAX_SEASONAL_COUNT = 6;
/** 월배당 등에서 비교하는 최근 회차 수. 기록이 이보다 적으면 판단하지 않는다 */
const RECENT_ROUNDS = 5;

/**
 * 새로 공시된 회차가 배당 감소인지. prior는 그보다 먼저 지급되는 회차들(지급일 오름차순).
 * 한 번 줄어든 뒤 같은 수준이 이어지면 처음에만 true다
 */
export const isDividendCut = (
  prior: DividendRound[],
  announced: DividendRound,
): boolean => {
  if (!isBelowUsual(prior, announced)) {
    return false;
  }
  const previous = prior.at(-1)!;
  return (
    announced.perShare.lt(previous.perShare) ||
    !isBelowUsual(prior.slice(0, -1), previous)
  );
};

const isBelowUsual = (
  prior: DividendRound[],
  round: DividendRound,
): boolean => {
  const usual = usualAmount(prior, round);
  return usual !== null && round.perShare.lte(usual.times(CUT_RATIO));
};

/**
 * 비교할 금액. 판단할 기록이 없으면 null.
 * - 월배당 이상: 최근 5회 중 가장 적은 금액. 커버드콜 ETF처럼 매달 오르내리는 금액에는 알리지 않는다
 * - 그 밖: 지난해 같은 회차(지급일 차이 15일 이내). 결산배당만 큰 종목을 감소로 보지 않는다.
 *   다만 지난 1년이 줄곧 같거나 한 방향으로만 바뀌었으면 계절성이 없는 것이므로 직전 회차
 */
const usualAmount = (
  prior: DividendRound[],
  round: DividendRound,
): Decimal | null => {
  const count = countPerYear(
    [...prior, round].map(({ paymentDate }) => paymentDate),
  );
  if (count === null) {
    return null;
  }
  const amounts = prior.map(({ perShare }) => perShare);
  if (count > MAX_SEASONAL_COUNT) {
    return prior.length < RECENT_ROUNDS
      ? null
      : Decimal.min(...amounts.slice(-RECENT_ROUNDS));
  }
  const yearAgo = addMonths(round.paymentDate, -12);
  const sameRound = prior.findLastIndex(
    ({ paymentDate }) =>
      Math.abs(daysBetween(paymentDate, yearAgo)) <= SCHEDULE_SHIFT_DAYS,
  );
  if (sameRound === -1) {
    return null;
  }
  // 한 회차 앞까지 봐야 결산배당 바로 다음 회차부터의 1년을 인상·인하로 잘못 보지 않는다
  return sameRound > 0 && isMonotonic(amounts.slice(sameRound - 1))
    ? amounts.at(-1)!
    : amounts[sameRound];
};
