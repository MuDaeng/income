import { z } from 'zod';
import {
  isSaleDateNotBeforePurchaseDate,
  positiveDecimalString,
  SALE_DATE_BEFORE_PURCHASE_DATE_ERROR,
} from './balance-fields.schema.js';

export const sellBalanceSchema = z
  .object({
    securityId: z.string().min(1),
    /** 매도할 매수분의 매수일 'YYYY-MM-DD' */
    purchaseDate: z.iso.date(),
    /** 매도할 매수분의 sequence (같은 매수일 안의 순번) */
    sequence: z.number().int().positive(),
    /** 매도 수량 (매도일의 주식 수 기준, 매수 뒤 분할이 있었으면 분할 후 수량) */
    amount: positiveDecimalString,
    /** 매도일 'YYYY-MM-DD' */
    saleDate: z.iso.date(),
    /**
     * 매도 단가(종목 통화, 매도일의 주식 수 기준 1주당). 생략하거나 null이면 조회할 때 매도일 종가로 추정한다
     */
    salePrice: positiveDecimalString.nullish(),
    /** 매도 환율(1 USD당 원화). KRW 종목은 무시, 생략하면 조회할 때 매도일(이전 최근) USD 종가 환율 */
    saleExchangeRate: positiveDecimalString.nullish(),
  })
  .refine(isSaleDateNotBeforePurchaseDate, SALE_DATE_BEFORE_PURCHASE_DATE_ERROR);

export type SellBalanceRequest = z.infer<typeof sellBalanceSchema>;
