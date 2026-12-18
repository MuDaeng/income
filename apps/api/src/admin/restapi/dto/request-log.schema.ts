import { z } from 'zod';
import { DATE_RANGE_ERROR, isOrderedDateRange } from '@app/common';

/** 요청 기록 조회 최대 건수 */
export const REQUEST_LOG_MAX_LIMIT = 200;

/** 상태코드 앞자리 (2 = 200~299) */
export const REQUEST_LOG_STATUS_GROUPS = ['2', '3', '4', '5'] as const;

const positiveIntQuery = z.coerce
  .number()
  .int('정수로 입력하세요.')
  .positive('1 이상이어야 합니다.');

export const requestLogSchema = z
  .object({
    /** 요청 날짜(KST) 시작, 포함. 생략하면 제한 없음 */
    from: z.iso.date().optional(),
    /** 요청 날짜(KST) 끝, 그날 23:59:59까지 포함. 생략하면 제한 없음 */
    to: z.iso.date().optional(),
    /** 클라이언트 IP, 정확히 일치 */
    ip: z.string().trim().min(1).max(45).optional(),
    /** 사용자 id */
    userId: positiveIntQuery.optional(),
    /** 상태코드 앞자리 */
    statusGroup: z.enum(REQUEST_LOG_STATUS_GROUPS).optional(),
    /** url 앞부분 일치 (예: /balance) */
    path: z.string().trim().min(1).max(2048).optional(),
    /** 커서: 이 id보다 작은 행만 (이전 페이지 마지막 id) */
    beforeId: positiveIntQuery.optional(),
    /** 최근 몇 건 (1~200, 기본 50) */
    limit: z.coerce
      .number()
      .int('정수로 입력하세요.')
      .min(1, '1 이상이어야 합니다.')
      .max(REQUEST_LOG_MAX_LIMIT, `${REQUEST_LOG_MAX_LIMIT} 이하여야 합니다.`)
      .default(50),
  })
  .refine(isOrderedDateRange, DATE_RANGE_ERROR);

export type RequestLogRequest = z.infer<typeof requestLogSchema>;
