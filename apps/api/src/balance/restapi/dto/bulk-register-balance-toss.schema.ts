import { z } from 'zod';
import { DECIMAL_STRING, DECIMAL_STRING_MESSAGE } from './balance-fields.schema.js';

/** 거래 유형 (Toss `transactionType`) */
export const TOSS_TRANSACTION_TYPES = [
  'BUY',
  'SELL',
  'SECURITIES_TRANSFER_IN',
  'SECURITIES_TRANSFER_OUT',
  'DEPOSIT',
  'WITHDRAWAL',
  'EXCHANGE_IN',
  'EXCHANGE_OUT',
  'DIVIDEND',
  'INTEREST',
  'FEE',
] as const;

/** 시장 국가 구분 (KR: KRX, US: NYSE·NASDAQ 등) */
export const TOSS_MARKET_COUNTRIES = ['KR', 'US'] as const;

/** 통화 코드 */
export const TOSS_CURRENCIES = ['KRW', 'USD'] as const;

/** 거래 상품군. ETF·리츠·ETN은 STOCK */
export const TOSS_ASSET_CLASSES = ['STOCK', 'BOND', 'OPTION'] as const;

/**
 * 알려진 값 + 그 밖의 문자열. Toss는 enum에 값을 추가할 수 있어 클라이언트가 모르는 값도 받아야 하므로
 * 목록 밖의 값도 허용한다 (`string & {}`는 알려진 값의 자동완성을 남기기 위함)
 */
export type LenientEnum<T extends string> = T | (string & {});

export type TossTransactionType = LenientEnum<
  (typeof TOSS_TRANSACTION_TYPES)[number]
>;
export type TossMarketCountry = LenientEnum<
  (typeof TOSS_MARKET_COUNTRIES)[number]
>;
export type TossCurrency = LenientEnum<(typeof TOSS_CURRENCIES)[number]>;
export type TossAssetClass = LenientEnum<(typeof TOSS_ASSET_CLASSES)[number]>;

/** 느슨한 enum: 비어 있지 않은 문자열이면 위 TOSS_* 목록에 없는 값도 통과 */
const lenientEnum = z.string().min(1);

/** 0 이상 십진수 문자열 (Toss 금액·수량은 부호 없음, 최대 30자). decimal은 string으로 받음 */
const unsignedDecimalString = z
  .string()
  .max(30)
  .regex(DECIMAL_STRING, DECIMAL_STRING_MESSAGE);

/** Toss 거래내역 한 건. 모든 금액은 `currency` 통화 */
export const tossTransactionSchema = z.object({
  /** 거래 유형. 취소 거래는 원거래의 유형을 유지 */
  transactionType: lenientEnum,
  /** 거래가 속한 시장 */
  marketCountry: lenientEnum,
  /** 이 거래의 모든 금액이 표시된 통화 */
  currency: lenientEnum,
  /** 종목 심볼. 채권·현금 거래는 null */
  symbol: z.string().min(1).nullable(),
  /** 거래 상품군. 종목과 관련 없는 현금 거래는 null */
  assetClass: lenientEnum.nullable(),
  /** 거래 시점의 ISIN. 옵션·현금 거래는 null */
  isinCode: z.string().min(1).nullable(),
  /** 수량. BUY·SELL·증권 입출고 외에는 null */
  quantity: unsignedDecimalString.nullable(),
  /** 매매 단가. BUY·SELL 외, 미결제는 null */
  filledPrice: unsignedDecimalString.nullable(),
  // amount·commission·tax·netAmount는 쓰지 않아 받지 않는다. Toss 응답을 그대로 보내도 z.object가 모르는 키를 버린다
  /** 환율 (1 USD당 KRW). USD 결제 완료 거래 외에는 null */
  exchangeRate: unsignedDecimalString.nullable(),
  /** KST 기준 결제일 'YYYY-MM-DD'. 미결제는 예상 결제일 */
  settlementDate: z.iso.date(),
  /** 결제 완료 여부 */
  settled: z.boolean(),
  /** 결제 완료 내역의 거래 처리일시 (ISO 8601, +09:00). 미결제는 null */
  transactionTime: z.iso.datetime({ offset: true }).nullable(),
  /** 국내 거래의 취소 여부 */
  isCancellation: z.boolean(),
});

/** 실제 출고(타사 이체 등)로 매도 처리할 출고 한 건. 응답 lentTransfers의 키를 그대로 보낸다 */
export const tossTransferKeySchema = z.object({
  isinCode: z.string().min(1),
  settlementDate: z.iso.date(),
  quantity: unsignedDecimalString,
  /** 같은 (ISIN, 결제일, 수량) 출고 안에서의 순번 (0부터) */
  index: z.number().int().min(0),
});

export const bulkRegisterBalanceTossSchema = z.object({
  /** 등록할 내 Toss 계좌 id (GET /accounts). 생략하면 첫 Toss 계좌, 없으면 일반 계좌를 새로 만든다 */
  accountId: z.number().int().positive().optional(),
  /** Toss 거래내역 조회 응답의 `transactions` */
  transactionList: z.array(tossTransactionSchema).min(1),
  /**
   * 매도로 처리할 출고. 출고는 기본으로 주식 빌려주기(대여 중)로 보고 매도하지 않으므로,
   * 실제로 주식이 나간 출고만 여기에 넣는다
   */
  confirmedTransfersOut: z.array(tossTransferKeySchema).default([]),
});

export type TossTransactionRequest = z.infer<typeof tossTransactionSchema>;
export type TossTransferKeyRequest = z.infer<typeof tossTransferKeySchema>;
export type BulkRegisterBalanceTossRequest = z.infer<
  typeof bulkRegisterBalanceTossSchema
>;
