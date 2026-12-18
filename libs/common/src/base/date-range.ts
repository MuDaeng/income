import {
  Between,
  type FindOperator,
  LessThanOrEqual,
  MoreThanOrEqual,
} from 'typeorm';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 'YYYY-MM-DD' 형식인지 (형식만 본다. 달력상 있는 날짜인지는 z.iso.date()가 검사) */
export const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && ISO_DATE.test(value);

/** 'YYYY-MM' 형식 (월 01~12). Zod 스키마의 .regex()에 쓴다 */
export const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 'YYYY-MM' 형식인지. 순서 비교 refine에서 형식이 틀린 값을 건너뛸 때 쓴다 ('YYYY-MM'은 문자열 비교가 순서와 같음) */
export const isYearMonth = (value: unknown): value is string =>
  typeof value === 'string' && YEAR_MONTH.test(value);

/**
 * 날짜 구간(from/to 'YYYY-MM-DD', 둘 다 포함)의 TypeORM where 조건.
 * 한쪽만 있으면 그쪽만 제한하고, 둘 다 없으면 null(조건 없음).
 * DATETIME 컬럼은 Date 경계(from 00:00:00, to 23:59:59)를 넘긴다
 */
export const dateRangeFilter = <T extends string | Date>(
  from: T | null | undefined,
  to: T | null | undefined,
): FindOperator<T> | null => {
  if (from && to) {
    return Between(from, to);
  }
  if (from) {
    return MoreThanOrEqual(from);
  }
  if (to) {
    return LessThanOrEqual(to);
  }
  return null;
};

/**
 * 날짜 구간 쿼리(from/to 'YYYY-MM-DD', 둘 다 선택)의 순서 검사.
 * 둘 다 있고 형식이 맞을 때만 from <= to를 본다 ('YYYY-MM-DD'는 문자열 비교가 날짜 순서와 같음).
 * 생략했거나 형식이 틀린 값은 true — 형식 오류는 각 필드의 z.iso.date()가 잡는다.
 */
export const isOrderedDateRange = ({
  from,
  to,
}: {
  from?: unknown;
  to?: unknown;
}): boolean =>
  !isIsoDate(from) || !isIsoDate(to) || from <= to;

/** isOrderedDateRange가 false일 때의 오류 (Zod refine 옵션) */
export const DATE_RANGE_ERROR = {
  message: '시작일은 종료일과 같거나 이전이어야 합니다.',
  path: ['from'],
};
