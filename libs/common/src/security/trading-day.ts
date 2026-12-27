import {
  addDays,
  isWeekend,
  lastIndexOnOrBefore,
} from '../base/iso-date.js';

/** date(포함) 이전 가장 가까운 평일 */
const weekdayOnOrBefore = (isoDate: string): string => {
  let date = isoDate;
  while (isWeekend(date)) {
    date = addDays(date, -1);
  }
  return date;
};

/** 미국 주식 결제일이 T+2에서 T+1로 바뀐 첫 체결일(미국 날짜) */
const US_T1_START = '2024-05-28';

/**
 * 미국 거래일 tradeDate에 체결한 주문의 국내 결제일(대금이 들어오고 나가는 날). 현지 결제일(T+1, 2024-05-28 전 체결은 T+2)보다
 * 국내에서 하루 늦다. 주말만 건너뛰고 미국·한국 휴장일은 반영하지 않아 휴장이 끼면 실제보다 이를 수 있다
 */
export const usdSettlementDate = (tradeDate: string): string => {
  let date = tradeDate;
  for (let left = tradeDate < US_T1_START ? 3 : 2; left > 0; ) {
    date = addDays(date, 1);
    if (!isWeekend(date)) {
      left -= 1;
    }
  }
  return date;
};

/** 거래일 목록이 이만큼 기준 날짜 앞부터 있어야 그 목록으로 계산한다 (시세 수집 시작 직후의 빈 구간 방지) */
const MIN_COVERAGE_DAYS = 7;

/**
 * date(포함) 이전 마지막 국내 거래일에서 count거래일 앞의 날짜.
 * 예: count 2, date 2024-12-31(휴장) → 마지막 거래일 12-30 → 12-26.
 *
 * tradingDays(오름차순 'YYYY-MM-DD' KRX 거래일)가 date를 덮으면(마지막 거래일 >= date, 첫 거래일이 date보다
 * 7일 이상 앞) 그 목록으로, 아니면(미래 날짜, 시세 수집 전 구간) 주말만 건너뛰는 평일 계산으로 대체한다.
 */
export const krwTradingDayBefore = (
  date: string,
  count: number,
  tradingDays: string[],
): string => {
  const covered =
    tradingDays.length > 0 &&
    tradingDays[tradingDays.length - 1] >= date &&
    tradingDays[0] <= addDays(date, -MIN_COVERAGE_DAYS);
  if (covered) {
    const last = lastIndexOnOrBefore(tradingDays, date);
    if (last >= count) {
      return tradingDays[last - count];
    }
  }
  let result = weekdayOnOrBefore(date);
  for (let i = 0; i < count; i++) {
    result = weekdayOnOrBefore(addDays(result, -1));
  }
  return result;
};
