import { z } from 'zod';
import { SecurityCompany } from '@app/common';
import {
  optionalAccountId,
  positiveDecimalString,
} from './balance-fields.schema.js';

export const bulkSellBalanceSchema = z.object({
  securityId: z.string().min(1),
  /** 매도할 매수분의 증권사 */
  securityCompany: z.enum(SecurityCompany),
  /** 매도할 내 계좌 id (GET /accounts). 생략하면 그 증권사의 첫 계좌 */
  accountId: optionalAccountId,
  /** 매도 수량 (매도일의 주식 수 기준, 매수일이 최근인 매수분부터 차례로 뺌) */
  amount: positiveDecimalString,
  /** 매도일 'YYYY-MM-DD'. 이날 이전(포함)에 산 매수분만 매도한다 */
  saleDate: z.iso.date(),
  /**
   * 매도 단가(종목 통화, 매도일의 주식 수 기준 1주당). 생략하거나 null이면 조회할 때 매도일 종가로 추정한다
   */
  salePrice: positiveDecimalString.nullish(),
  /** 매도 환율(1 USD당 원화). KRW 종목은 무시, 생략하면 조회할 때 매도일(이전 최근) USD 종가 환율 */
  saleExchangeRate: positiveDecimalString.nullish(),
});

export type BulkSellBalanceRequest = z.infer<typeof bulkSellBalanceSchema>;
