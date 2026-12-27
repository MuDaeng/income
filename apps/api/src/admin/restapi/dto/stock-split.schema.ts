import { Decimal } from 'decimal.js';
import { z } from 'zod';
import {
  DECIMAL_STRING,
  positiveDecimalString,
} from '../../../balance/restapi/dto/balance-fields.schema.js';

/** 분할 비율의 한쪽 주식 수. 소수 6자리(저장 자릿수)로 정확히 나타낼 수 있어야 한다 */
const splitRatio = positiveDecimalString.max(14).refine(
  // Zod 4는 앞 검증이 실패해도 refine을 실행하므로, 형식이 틀린 값은 건너뛴다
  (value) =>
    !DECIMAL_STRING.test(value) || new Decimal(value).decimalPlaces() <= 6,
  '소수 6자리까지 입력할 수 있습니다.',
);

/** 분할 하나 삭제 (DELETE /admin/stock-splits 쿼리) */
export const stockSplitKeySchema = z.object({
  /** 종목 ISIN 코드 (Security.id) */
  securityId: z.string().trim().min(1, 'ISIN 코드를 입력하세요.'),
  /** 새 주식 수·가격으로 거래를 시작하는 날 'YYYY-MM-DD' (미국은 미국 날짜) */
  effectiveDate: z.iso.date(),
});

export type StockSplitKeyRequest = z.infer<typeof stockSplitKeySchema>;

/** 분할·병합 등록 (POST /admin/stock-splits 본문). 옛 ratioFrom주가 새 ratioTo주가 된다 */
export const registerStockSplitSchema = stockSplitKeySchema.extend({
  /** 분할 전 주식 수 (10:1 분할이면 '1', 1:10 병합이면 '10') */
  ratioFrom: splitRatio,
  /** 분할 후 주식 수 (10:1 분할이면 '10', 1:10 병합이면 '1') */
  ratioTo: splitRatio,
});

export type RegisterStockSplitRequest = z.infer<typeof registerStockSplitSchema>;
