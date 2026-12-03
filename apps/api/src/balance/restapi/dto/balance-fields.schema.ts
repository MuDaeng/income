import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { isIsoDate } from '@app/common';

/** 부호 없는 십진수 문자열 형식 (예: '10', '123.45') */
export const DECIMAL_STRING = /^\d+(\.\d+)?$/;

/** DECIMAL_STRING 형식이 아닐 때의 오류 메시지 */
export const DECIMAL_STRING_MESSAGE = '숫자 문자열이어야 합니다. (예: "10", "123.45")';

/** 0 이상 십진수 문자열 (증권사 거래내역의 금액·수량은 부호 없음, 최대 30자). decimal은 string으로 받음 */
export const unsignedDecimalString = z
  .string()
  .max(30)
  .regex(DECIMAL_STRING, DECIMAL_STRING_MESSAGE);

/**
 * 알려진 값 + 그 밖의 문자열. 증권사(Toss·KIS)는 enum에 값을 추가할 수 있어 클라이언트가 모르는 값도 받아야 하므로
 * 목록 밖의 값도 허용한다 (`string & {}`는 알려진 값의 자동완성을 남기기 위함)
 */
export type LenientEnum<T extends string> = T | (string & {});

/** 느슨한 enum: 비어 있지 않은 문자열이면 알려진 목록에 없는 값도 통과 */
export const lenientEnum = z.string().min(1);

/** 0보다 큰 십진수 문자열 (예: '10', '0.123456'). decimal은 string으로 받음 */
export const positiveDecimalString = z
  .string()
  .regex(DECIMAL_STRING, DECIMAL_STRING_MESSAGE)
  // Zod 4는 regex가 실패해도 refine을 실행하므로, 형식이 틀린 값은 여기서 건너뜀 (new Decimal('abc')는 예외)
  .refine(
    (value) => !DECIMAL_STRING.test(value) || new Decimal(value).gt(0),
    '0보다 커야 합니다.',
  );

/**
 * 매도일이 매수일과 같거나 이후인지. 'YYYY-MM-DD'는 문자열 비교가 날짜 순서와 같음.
 * 형식이 틀린 값은 각 필드 검증이 잡으므로 건너뜀 (Zod 4는 필드 검증이 실패해도 object refine을 실행할 수 있음)
 */
export function isSaleDateNotBeforePurchaseDate({
  purchaseDate,
  saleDate,
}: {
  purchaseDate: string;
  saleDate?: string | null;
}): boolean {
  return (
    !saleDate ||
    !isIsoDate(saleDate) ||
    !isIsoDate(purchaseDate) ||
    saleDate >= purchaseDate
  );
}

export const SALE_DATE_BEFORE_PURCHASE_DATE_ERROR = {
  message: '매도일은 매수일과 같거나 이후여야 합니다.',
  path: ['saleDate'],
};

/** 요청 본문의 계좌 id (선택, 양의 정수). 생략하면 그 API가 정한 기본 계좌 */
export const optionalAccountId = z.number().int().positive().optional();

/** 쿼리 문자열의 계좌 id (선택, 양의 정수로 변환). 생략하면 모든 계좌 */
export const optionalAccountIdQuery = z.coerce
  .number()
  .int()
  .positive()
  .optional();

/** 쿼리 문자열의 선택 boolean ('true'·'false'·'1'·'0'·'yes'·'no' 등). 생략하면 undefined */
export const optionalBooleanQuery = z.stringbool().optional();
