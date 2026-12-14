/** 한국 표준시 UTC 오프셋 (서머타임 없음) */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** KST 벽시계 일시 'YYYY-MM-DDTHH:mm:ss' → Date (형식 검사 없음) */
export const parseKstDateTime = (localDateTime: string): Date =>
  new Date(`${localDateTime}+09:00`);

/** Date → KST 벽시계 일시 'YYYY-MM-DDTHH:mm:ss' (Node 서버 시간대와 무관) */
export const formatKstDateTime = (date: Date): string =>
  new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 19);
