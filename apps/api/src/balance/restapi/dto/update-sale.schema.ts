import { z } from 'zod';
import { positiveDecimalString } from './balance-fields.schema.js';

/** 매도 행 하나의 매도가·매도 환율 수정 (PATCH /balance/purchases/sale 본문) */
export const updateSaleSchema = z.object({
  /** 종목 ISIN 코드 (Security.id) */
  securityId: z.string().trim().min(1, 'ISIN 코드를 입력하세요.'),
  /** 수정할 매도 행의 매수일 'YYYY-MM-DD' */
  purchaseDate: z.iso.date(),
  /** 수정할 매도 행의 sequence (같은 매수일 안의 순번) */
  sequence: z.number().int().positive(),
  /** 매도 단가(종목 통화, 매도일의 주식 수 기준 1주당). null이면 지워서 다시 매도일 종가로 추정 */
  salePrice: positiveDecimalString.nullable(),
  /** 매도 환율(1 USD당 원화). 생략하면 그대로, null이면 지워서 매도일 환율로 계산. KRW 종목은 무시 */
  saleExchangeRate: positiveDecimalString.nullish(),
});

export type UpdateSaleRequest = z.infer<typeof updateSaleSchema>;
