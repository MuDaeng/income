/** 'YYYY-MM-DD' 날짜 문자열 헬퍼 (모두 UTC 날짜 기준으로 계산) */

/** Date의 UTC 날짜 'YYYY-MM-DD' */
export const formatIsoDate = (date: Date): string =>
  date.toISOString().slice(0, 10);

export const parseIsoDate = (isoDate: string): Date =>
  new Date(`${isoDate}T00:00:00Z`);

export const addDays = (isoDate: string, days: number): string => {
  const date = parseIsoDate(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return formatIsoDate(date);
};

export const addYears = (isoDate: string, years: number): string => {
  const date = parseIsoDate(isoDate);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return formatIsoDate(date);
};

/** 다음 달 1일 'YYYY-MM-DD' */
export const nextMonthFirst = (isoDate: string): string => {
  const date = parseIsoDate(isoDate);
  return formatIsoDate(
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)),
  );
};

/** 그 날짜가 토·일인지 (UTC 날짜 기준) */
export const isWeekend = (isoDate: string): boolean => {
  const day = parseIsoDate(isoDate).getUTCDay();
  return day === 0 || day === 6;
};

/** 'YYYY-MM-DD' → 'YYYYMMDD' */
export const toYmd = (isoDate: string): string => isoDate.replaceAll('-', '');

/** 'YYYYMMDD' → 'YYYY-MM-DD' (형식 검사 없음) */
export const fromYmd = (ymd: string): string =>
  `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;

/** 그 시간대(IANA, 예: 'America/New_York') 기준 오늘 'YYYY-MM-DD' */
export const todayIn = (timeZone: string): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());

/** 한국 시간 기준 오늘 'YYYY-MM-DD' */
export const todayInSeoul = (): string => todayIn('Asia/Seoul');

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
  closedDateIn('Asia/Seoul', KRW_MARKET_CLOSE, now);

/**
 * 조회 API가 KIS로 채울 미국 시세 날짜(미국 거래일): 미국 동부 시간 16:30 전이면 그쪽 어제, 이후면 그쪽 오늘.
 * 한국 시간으로는 대략 06:30(서머타임 05:30)부터 전날 미국 장 종가를 채운다
 */
export const usdPriceDate = (now: Date = new Date()): string =>
  closedDateIn('America/New_York', USD_MARKET_CLOSE, now);
