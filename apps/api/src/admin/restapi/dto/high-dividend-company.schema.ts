import { z } from 'zod';

/**
 * 고배당기업 분리과세가 적용되는 배당 지급연도. 2026-01-01 이후 받는 배당부터,
 * 2028-12-31이 속하는 사업연도에 발생한 배당(2029년 지급)까지 (조세특례제한법 제104조의27)
 */
export const HIGH_DIVIDEND_FIRST_YEAR = 2026;
export const HIGH_DIVIDEND_LAST_YEAR = 2029;

const YEAR_ERROR = `배당 지급연도는 ${HIGH_DIVIDEND_FIRST_YEAR}~${HIGH_DIVIDEND_LAST_YEAR}년이어야 합니다.`;

/** 고배당기업 지정 하나 삭제 (DELETE /admin/high-dividend-companies 쿼리) */
export const highDividendCompanyKeySchema = z.object({
  /** 종목 ISIN 코드 (Security.id) */
  securityId: z.string().trim().min(1, 'ISIN 코드를 입력하세요.'),
  /** 배당 지급연도 */
  year: z.coerce.number().int().min(HIGH_DIVIDEND_FIRST_YEAR, YEAR_ERROR).max(HIGH_DIVIDEND_LAST_YEAR, YEAR_ERROR),
});

export type HighDividendCompanyKeyRequest = z.infer<typeof highDividendCompanyKeySchema>;

/** 고배당기업 지정 등록 (POST /admin/high-dividend-companies 본문) */
export const registerHighDividendCompanySchema = z.object({
  /** 종목 ISIN 코드 (Security.id), KRW 개별주식만 */
  securityId: highDividendCompanyKeySchema.shape.securityId,
  /** 배당 지급연도 */
  year: z.number().int().min(HIGH_DIVIDEND_FIRST_YEAR, YEAR_ERROR).max(HIGH_DIVIDEND_LAST_YEAR, YEAR_ERROR),
  /** 메모 (예: 2026-03-20 공시) */
  memo: z.string().trim().max(255, '255자 이하여야 합니다.').optional(),
});

export type RegisterHighDividendCompanyRequest = z.infer<
  typeof registerHighDividendCompanySchema
>;
