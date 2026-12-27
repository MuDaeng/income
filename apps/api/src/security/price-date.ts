import {
  addDays,
  Currency,
  isWeekend,
  SEOUL_TIME_ZONE,
  US_EASTERN_TIME_ZONE,
} from '@app/common';

/** 국내 정규장 마감 시각(한국 시간 'HH:mm'). 이 전에는 그날 시세가 아직 확정되지 않음 */
export const KRW_MARKET_CLOSE = '15:30';

/** 미국 정규장 마감 뒤 KIS 일봉이 확정됐다고 보는 시각(미국 동부 'HH:mm', 16:00 마감 + 여유 30분) */
export const USD_MARKET_CLOSE = '16:30';

/** 그 시간대의 now가 close('HH:mm') 전이면 어제, 이후면 오늘 'YYYY-MM-DD' (그날 장이 끝났는지) */
const closedDateIn = (timeZone: string, close: string, now: Date): string => {
  const [date, time] = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .split(' ');
  return time < close ? addDays(date, -1) : date;
};

/** 조회 API가 KIS로 채울 국내 시세 날짜: 한국 시간 15:30 전이면 어제, 15:30부터 오늘 */
export const krwPriceDate = (now: Date = new Date()): string =>
  closedDateIn(SEOUL_TIME_ZONE, KRW_MARKET_CLOSE, now);

/**
 * 조회 API가 KIS로 채울 미국 시세 날짜(미국 거래일): 미국 동부 시간 16:30 전이면 그쪽 어제, 이후면 그쪽 오늘.
 * 한국 시간으로는 대략 06:30(서머타임 05:30)부터 전날 미국 장 종가를 채운다
 */
export const usdPriceDate = (now: Date = new Date()): string =>
  closedDateIn(US_EASTERN_TIME_ZONE, USD_MARKET_CLOSE, now);

/**
 * 한국 날짜 date 기준으로 확정된 종가를 찾을 때 볼 마지막 시세 날짜 (그 날짜 이전 최근 종가를 찾는다).
 * - USD: 시세는 미국 거래일 날짜로 저장되고 미국 D일 종가는 한국 D+1 새벽에 확정 → date − 1
 * - KRW: krwPriceDate()를 넘지 않음 (15:30 장 마감 전이면 오늘 대신 전날까지)
 * 시장(통화)을 새로 지원하면 그 시장의 마감 규칙을 여기에 더한다.
 */
export const priceLookupDate = (
  currency: Currency,
  date: string,
  now: Date = new Date(),
): string => {
  if (currency === Currency.USD) {
    return addDays(date, -1);
  }
  const confirmed = krwPriceDate(now);
  return date < confirmed ? date : confirmed;
};

/**
 * 체결일(매수일·매도일) 당일의 종가를 찾을 때 볼 마지막 시세 날짜.
 * USD 체결일은 시세와 같은 미국 거래일로 저장되므로(직접 등록은 그 날짜 시세의 저가~고가로 검증, KIS는 현지 날짜)
 * priceLookupDate처럼 하루 당기지 않는다. KRW는 15:30 장 마감 전이면 전날까지
 */
export const tradePriceLookupDate = (
  currency: Currency,
  tradeDate: string,
  now: Date = new Date(),
): string =>
  currency === Currency.USD
    ? tradeDate
    : priceLookupDate(currency, tradeDate, now);

/**
 * 기간 수익률에서 USD 시작 기준 종가를 찾을 마지막 날짜. 시작일의 미국 하루치(시작일 기준 가장 최근에 끝난
 * 미국 거래일의 변동)가 기간에 들어가도록, 그 거래일 직전 종가를 고른다.
 * - lookupDate: 시작일의 미국 날짜(priceLookupDate(USD, from) = from − 1)
 * - sessionDate: 그 종목의 lookupDate 이전 최근 일봉 날짜, latestDate: 그 종목의 가장 최근 일봉 날짜
 *
 * sessionDate가 lookupDate면(그날 장이 있었음) lookupDate − 1까지. 그 사이 빈 날이 확정된 휴장이면
 * (모두 주말이거나, lookupDate보다 뒤 일봉이 이미 있음) sessionDate − 1까지로 당긴다.
 * 예: 월요일 시작 → lookupDate 일요일, sessionDate 금요일 → 목요일까지 (금요일 변동이 들어감).
 * 평일인데 아직 수집 전이면 당기지 않는다(그날 일봉이 들어오기 전까지 0).
 */
export const usdStartLookupDate = (
  lookupDate: string,
  sessionDate: string | null,
  latestDate: string | null,
): string => {
  if (sessionDate === null || sessionDate >= lookupDate) {
    return addDays(lookupDate, -1);
  }
  let onlyWeekend = true;
  for (
    let date = addDays(sessionDate, 1);
    date <= lookupDate;
    date = addDays(date, 1)
  ) {
    if (!isWeekend(date)) {
      onlyWeekend = false;
      break;
    }
  }
  const closedGap =
    onlyWeekend || (latestDate !== null && latestDate > lookupDate);
  return closedGap ? addDays(sessionDate, -1) : addDays(lookupDate, -1);
};
