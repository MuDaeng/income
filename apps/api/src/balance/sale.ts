import { Decimal } from 'decimal.js';
import {
  Currency,
  type DailySecurity,
  type PurchaseDateBalance,
  SaleKind,
  toKrw,
  truncateByCurrency,
  truncateRate,
} from '@app/common';
import {
  convertPerShare,
  multiplyShares,
  type SplitRatio,
} from '../security/stock-split.js';
import { sumDecimals } from './money.js';
import { quantityOn } from './purchase-basis.js';

/** 매도 행에 저장하는 매도 조건 */
export type SaleTerms = Pick<
  PurchaseDateBalance,
  'salePrice' | 'saleExchangeRate' | 'saleKind'
>;

/** 매도가를 모르는 매매 (조회할 때 매도일 종가로 추정한다) */
export const UNKNOWN_SALE_TERMS: SaleTerms = {
  salePrice: null,
  saleExchangeRate: null,
  saleKind: SaleKind.TRADE,
};

/** 0이거나 없으면 null */
const positiveOrNull = (value: string | null | undefined): string | null =>
  value != null && new Decimal(value).gt(0) ? value : null;

/** 입력(요청 본문·증권사 거래내역)의 매도가·매도 환율을 저장할 매도 조건으로 만든다. 없는 값은 null(조회 시 추정) */
export const saleTermsOf = (
  input: {
    salePrice?: string | null;
    saleExchangeRate?: string | null;
  },
  currency: Currency,
  saleKind: SaleKind = SaleKind.TRADE,
): SaleTerms => ({
  salePrice: salePriceForSave(input.salePrice, currency),
  saleExchangeRate: saleRateForSave(input.saleExchangeRate, currency),
  saleKind,
});

/** 저장할 매도가: 종목 통화로 버림. 없거나 0(버린 뒤 0 포함)이면 null(추정) */
export const salePriceForSave = (
  price: string | null | undefined,
  currency: Currency,
): string | null => {
  const input = positiveOrNull(price);
  return input && positiveOrNull(truncateByCurrency(input, currency));
};

/** 저장할 매도 환율: 소수 6자리 버림. KRW 종목이거나 없거나 0이면 null(매도일 환율) */
export const saleRateForSave = (
  rate: string | null | undefined,
  currency: Currency,
): string | null => {
  const input = currency === Currency.KRW ? null : positiveOrNull(rate);
  return input && positiveOrNull(truncateRate(input));
};

/** 매매로 판 행인지 (미매도·출고면 false) */
export const isTradeSale = <
  T extends Pick<PurchaseDateBalance, 'saleDate' | 'saleKind'>,
>(
  purchase: T,
): purchase is T & { saleDate: string } =>
  purchase.saleDate !== null && purchase.saleKind !== SaleKind.TRANSFER_OUT;

/** 매도 한 건의 금액 (종목 통화) */
export interface Sale {
  /** 매도일 기준 1주당 매도가 */
  price: Decimal;
  /** 매도금액 = 매도가 × 매도일 기준 수량 */
  amount: Decimal;
  /** 저장된 매도가가 없어 종가로 추정했으면 true */
  estimated: boolean;
}

/**
 * 매도 행의 매도가·매도금액. 저장된 매도가가 있으면 그 값, 없으면 close(매도일 이전 최근 종가)로 추정한다. 둘 다 없으면 null.
 * close는 그 날짜의 주식 수 기준이라 수량도 같은 날짜로 환산해 곱하고, 매도가는 매도일 기준으로 환산해 돌려준다
 */
export const saleOf = (
  purchase: Pick<
    PurchaseDateBalance,
    'purchaseDate' | 'basisDate' | 'amount' | 'salePrice'
  > & { saleDate: string },
  splits: readonly SplitRatio[],
  close: Pick<DailySecurity, 'date' | 'closingPrice'> | null,
): Sale | null => {
  const { saleDate, salePrice } = purchase;
  if (salePrice != null) {
    return {
      price: new Decimal(salePrice),
      amount: multiplyShares(quantityOn(purchase, splits, saleDate), salePrice),
      estimated: false,
    };
  }
  return close
    ? {
        price: convertPerShare(close.closingPrice, splits, close.date, saleDate),
        amount: multiplyShares(
          quantityOn(purchase, splits, close.date),
          close.closingPrice,
        ),
        estimated: true,
      }
    : null;
};

/** 매도 행 하나의 원화 매매손익. 매도가나 환율을 몰라 계산하지 못했으면 krwProfit null */
export interface RealizedLot {
  krwProfit: Decimal | null;
  estimated: boolean;
}

/** 매매손익 합과 추정·제외한 매도 행 수 (응답 필드) */
export interface RealizedSummary {
  realizedProfit: string;
  estimatedSaleCount: number;
  missingSaleCount: number;
}

/** 매도 행들의 매매손익 합(원화 정수 버림). 계산하지 못한 행은 합에서 빼고 missingSaleCount로 센다 */
export const summarizeRealized = (lots: RealizedLot[]): RealizedSummary => {
  const known = lots.filter((lot) => lot.krwProfit !== null);
  return {
    realizedProfit: toKrw(sumDecimals(known.map((lot) => lot.krwProfit))),
    estimatedSaleCount: known.filter((lot) => lot.estimated).length,
    missingSaleCount: lots.length - known.length,
  };
};

/** 종목별 매매손익의 합계 (응답에 보이는 버림 후 값을 더한다) */
export const totalRealized = (items: RealizedSummary[]): RealizedSummary => ({
  realizedProfit: toKrw(sumDecimals(items.map((item) => item.realizedProfit))),
  estimatedSaleCount: items.reduce((sum, i) => sum + i.estimatedSaleCount, 0),
  missingSaleCount: items.reduce((sum, i) => sum + i.missingSaleCount, 0),
});
