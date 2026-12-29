import {
  addDays,
  isWeekend,
  lastIndexOnOrBefore,
} from '../base/iso-date.js';

/** 한 시장의 거래일 자료. TradingDayReader가 읽는다. 없으면 주말만 건너뛴다 */
export interface TradingCalendar {
  /** 저장된 시세가 있는 거래일, 오름차순 'YYYY-MM-DD'. 지난 날짜는 이 목록이 우선이다 */
  tradingDays: readonly string[];
  /** 저장된 휴장일(평일). 시세가 아직 없는 날짜에 쓴다 */
  holidays: ReadonlySet<string>;
}

/** date(포함) 이전 가장 가까운, 주말도 휴장일도 아닌 날 */
const openDayOnOrBefore = (
  isoDate: string,
  holidays: ReadonlySet<string>,
): string => {
  let date = isoDate;
  while (isWeekend(date) || holidays.has(date)) {
    date = addDays(date, -1);
  }
  return date;
};

/** 거래일 목록이 이만큼 기준 날짜 앞부터 있어야 그 목록으로 계산한다 (시세 수집 시작 직후의 빈 구간 방지) */
const MIN_COVERAGE_DAYS = 7;

/**
 * date(포함) 이전 마지막 거래일에서 count거래일 앞의 날짜.
 * 예: count 2, date 2024-12-31(휴장) → 마지막 거래일 12-30 → 12-26.
 *
 * tradingDays가 date를 덮으면(마지막 거래일 >= date, 첫 거래일이 date보다 7일 이상 앞) 그 목록으로,
 * 아니면(미래 날짜, 시세 수집 전 구간) 주말과 저장된 휴장일을 건너뛰어 계산한다.
 */
export const tradingDayBefore = (
  date: string,
  count: number,
  { tradingDays, holidays }: TradingCalendar,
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
  let result = openDayOnOrBefore(date, holidays);
  for (let i = 0; i < count; i++) {
    result = openDayOnOrBefore(addDays(result, -1), holidays);
  }
  return result;
};

/** 그날 장이 열리는지. 저장된 시세의 첫날~마지막 날 사이면 시세가 있는 날, 그 밖에는 주말도 휴장일도 아닌 날 */
const isTradingDay = (
  date: string,
  { tradingDays, holidays }: TradingCalendar,
): boolean => {
  if (
    tradingDays.length > 0 &&
    tradingDays[0] <= date &&
    date <= tradingDays[tradingDays.length - 1]
  ) {
    return tradingDays[lastIndexOnOrBefore(tradingDays, date)] === date;
  }
  return !isWeekend(date) && !holidays.has(date);
};

/** date 뒤로 isOpen인 날을 count번 센 날짜 */
const dayAfter = (
  date: string,
  count: number,
  isOpen: (date: string) => boolean,
): string => {
  let result = date;
  for (let left = count; left > 0; ) {
    result = addDays(result, 1);
    if (isOpen(result)) {
      left -= 1;
    }
  }
  return result;
};

/** 미국 주식 결제일이 T+2에서 T+1로 바뀐 첫 체결일(미국 날짜) */
const US_T1_START = '2024-05-28';

/**
 * 연말 폐장일(그해 마지막 평일)인지. 주식시장은 쉬지만 은행 영업일이라 해외주식 대금은 결제된다
 * (KIS 휴장일조회의 12-31은 bzdy_yn = Y, 근거는 docs/api/capital-gains.md)
 */
const isKrxYearEndClosing = (date: string): boolean => {
  const nextWeekday = dayAfter(date, 1, (next) => !isWeekend(next));
  return !isWeekend(date) && nextWeekday.slice(0, 4) !== date.slice(0, 4);
};

/**
 * 미국 거래일 tradeDate에 체결한 주문의 국내 결제일(대금이 들어오고 나가는 날).
 * 현지 결제일은 미국 거래일로 T+1(2024-05-28 전 체결은 T+2)이고, 국내에서는 그다음 국내 영업일이다
 */
export const usdSettlementDate = (
  tradeDate: string,
  us: TradingCalendar,
  korea: TradingCalendar,
): string => {
  const settledInUs = dayAfter(
    tradeDate,
    tradeDate < US_T1_START ? 2 : 1,
    (date) => isTradingDay(date, us),
  );
  return dayAfter(
    settledInUs,
    1,
    (date) => isTradingDay(date, korea) || isKrxYearEndClosing(date),
  );
};
