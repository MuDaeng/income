import { z } from 'zod';
import {
  type LenientEnum,
  lenientEnum,
  unsignedDecimalString,
} from './balance-fields.schema.js';

/** 국내·미국 구분 (trgetter `market`) */
export const KIWOOM_MARKETS = ['DOMESTIC', 'US'] as const;

/** 매매 구분 (trgetter `side`, 그 외는 키움 적요명 그대로) */
export const KIWOOM_SIDES = ['BUY', 'SELL'] as const;

export type KiwoomMarket = LenientEnum<(typeof KIWOOM_MARKETS)[number]>;
export type KiwoomSide = LenientEnum<(typeof KIWOOM_SIDES)[number]>;

/**
 * 키움증권 매매 거래내역 한 건 (trgetter `GET /tr/kiwoom`의 transactionList 원소).
 * 매매(매수·매도)만 오고, 환율은 없다
 */
export const kiwoomTransactionSchema = z.object({
  /** 국내·미국 구분 */
  market: lenientEnum,
  /** 키움 원장의 거래일자 'YYYY-MM-DD' (국내 매매는 결제일) */
  tradeDate: z.iso.date(),
  /** 체결일 'YYYY-MM-DD' (국내만, 미국은 null) */
  executionDate: z.iso.date().nullish(),
  /** 거래번호 (건너뛴 거래를 알려줄 때만 쓴다) */
  tradeNo: z.string().nullish(),
  /** 매매 구분 */
  side: z.string().nullish(),
  /** 종목 코드 (국내 6자리 / 미국 티커) */
  symbol: z.string().nullish(),
  /** ISIN. 종목은 이것으로 찾는다 */
  isinCode: z.string().nullish(),
  /** 수량 */
  quantity: unsignedDecimalString.nullish(),
  /** 단가 */
  price: unsignedDecimalString.nullish(),
  // name·exchange·currency·amount·commission·tax·netAmount는 쓰지 않아 받지 않는다. 그대로 보내도 z.object가 모르는 키를 버린다
});

export const bulkRegisterBalanceKiwoomSchema = z.object({
  /** 등록할 내 키움증권 계좌 id (GET /accounts). 생략하면 첫 키움증권 계좌, 없으면 일반 계좌를 새로 만든다 */
  accountId: z.number().int().positive().optional(),
  /** trgetter 응답의 계좌번호. 저장하지 않으며 계좌는 accountId로 정한다 (응답 원소를 그대로 보낼 수 있게 받기만 함) */
  accountNo: z.string().optional(),
  /** 그 계좌의 매매 거래내역 전체 */
  transactionList: z.array(kiwoomTransactionSchema).min(1),
});

export type KiwoomTransactionRequest = z.infer<typeof kiwoomTransactionSchema>;
export type BulkRegisterBalanceKiwoomRequest = z.infer<
  typeof bulkRegisterBalanceKiwoomSchema
>;
