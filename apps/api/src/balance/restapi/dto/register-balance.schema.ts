import { z } from 'zod';
import { SecurityCompany } from '@app/common';
import {
  isSaleDateNotBeforePurchaseDate,
  optionalAccountId,
  positiveDecimalString,
  SALE_DATE_BEFORE_PURCHASE_DATE_ERROR,
} from './balance-fields.schema.js';

export const registerBalanceSchema = z
  .object({
    securityId: z.string().min(1),
    /** 매수한 증권사 */
    securityCompany: z.enum(SecurityCompany),
    /** 매수한 내 계좌 id (GET /accounts). 생략하면 그 증권사의 첫 계좌, 없으면 일반 계좌를 새로 만든다 */
    accountId: optionalAccountId,
    /** 'YYYY-MM-DD' */
    purchaseDate: z.iso.date(),
    /** 수량 */
    amount: positiveDecimalString,
    /** 매수 단가 */
    price: positiveDecimalString,
    /** 매도일 'YYYY-MM-DD'. 보유 중이면 생략하거나 null */
    saleDate: z.iso.date().nullish(),
    /** 구매 환율(1 USD당 원화). KRW 종목은 무시, USD 종목에서 생략하면 매수일(이전 최근) USD 종가 환율 */
    exchangeRate: positiveDecimalString.nullish(),
  })
  .refine(isSaleDateNotBeforePurchaseDate, SALE_DATE_BEFORE_PURCHASE_DATE_ERROR);

export type RegisterBalanceRequest = z.infer<typeof registerBalanceSchema>;
