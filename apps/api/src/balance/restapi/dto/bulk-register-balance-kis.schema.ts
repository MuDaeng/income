import { z } from 'zod';
import {
  type LenientEnum,
  lenientEnum,
  unsignedDecimalString,
} from './balance-fields.schema.js';

/** 국내·해외 구분 (trgetter `market`) */
export const KIS_MARKETS = ['DOMESTIC', 'OVERSEAS'] as const;

/** 매매 구분 (trgetter `side`) */
export const KIS_SIDES = ['BUY', 'SELL'] as const;

export type KisMarket = LenientEnum<(typeof KIS_MARKETS)[number]>;
export type KisSide = LenientEnum<(typeof KIS_SIDES)[number]>;

/**
 * 한국투자증권 주문체결 한 건 (trgetter `GET /tr/kis`의 transactionList 원소).
 * 체결된 주문만 오고, 수수료·세금·결제일·환율은 없다
 */
export const kisOrderExecutionSchema = z.object({
  /** 국내·해외 구분 */
  market: lenientEnum,
  /** 주문일 'YYYY-MM-DD' (해외는 현지 날짜) */
  orderDate: z.iso.date(),
  /** 주문번호 (건너뛴 거래를 알려줄 때만 쓴다) */
  orderNo: z.string().nullish(),
  /** 매매 구분 */
  side: lenientEnum,
  /** 종목 코드 (국내 6자리 / 해외 티커, 클래스주는 'BRK/B') */
  symbol: z.string().trim().min(1),
  /** 거래소 (국내 KRX·NXT, 해외 NASD·NYSE·AMEX 등) */
  exchange: z.string().nullish(),
  /** 거래 통화 (KRW·USD) */
  currency: lenientEnum,
  /** 체결 수량 */
  executedQuantity: unsignedDecimalString.nullable(),
  /** 체결 평균가 */
  executedPrice: unsignedDecimalString.nullable(),
  // orderTime·name·orderQuantity·executedAmount는 쓰지 않아 받지 않는다. 그대로 보내도 z.object가 모르는 키를 버린다
});

export const bulkRegisterBalanceKisSchema = z.object({
  /** 등록할 내 한국투자증권 계좌 id (GET /accounts). 생략하면 첫 한국투자증권 계좌, 없으면 일반 계좌를 새로 만든다 */
  accountId: z.number().int().positive().optional(),
  /** trgetter 응답의 계좌번호. 저장하지 않으며 계좌는 accountId로 정한다 (응답 원소를 그대로 보낼 수 있게 받기만 함) */
  accountNo: z.string().optional(),
  /** 그 계좌의 주문체결내역 전체 */
  transactionList: z.array(kisOrderExecutionSchema).min(1),
});

export type KisOrderExecutionRequest = z.infer<typeof kisOrderExecutionSchema>;
export type BulkRegisterBalanceKisRequest = z.infer<
  typeof bulkRegisterBalanceKisSchema
>;
