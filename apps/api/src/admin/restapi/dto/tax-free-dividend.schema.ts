import { z } from 'zod';
import { DATE_RANGE_ERROR, isOrderedDateRange } from '@app/common';

/** 비과세 배당(감액배당) 기간 등록 (POST /admin/tax-free-dividends 본문) */
export const registerTaxFreeDividendSchema = z
  .object({
    /** 종목 ISIN 코드 (Security.id), KRW 종목만 */
    securityId: z.string().trim().min(1, 'ISIN 코드를 입력하세요.'),
    /** 비과세 시작 배당 기준일 'YYYY-MM-DD' (포함) */
    from: z.iso.date(),
    /** 비과세 마지막 배당 기준일 'YYYY-MM-DD' (포함). 생략하면 끝 없음 */
    to: z.iso.date().optional(),
    /** 메모 (예: 자본준비금 감액배당 2026~2030) */
    memo: z.string().trim().max(255, '255자 이하여야 합니다.').optional(),
  })
  .refine(isOrderedDateRange, DATE_RANGE_ERROR);

export type RegisterTaxFreeDividendRequest = z.infer<
  typeof registerTaxFreeDividendSchema
>;

/** 비과세 배당 기간 하나 삭제 (DELETE /admin/tax-free-dividends 쿼리) */
export const taxFreeDividendKeySchema = z.object({
  /** 종목 ISIN 코드 (Security.id) */
  securityId: z.string().trim().min(1, 'ISIN 코드를 입력하세요.'),
  /** 삭제할 기간의 시작 기준일 'YYYY-MM-DD' */
  from: z.iso.date(),
});

export type TaxFreeDividendKeyRequest = z.infer<typeof taxFreeDividendKeySchema>;
