import { Decimal } from 'decimal.js';
import {
  Currency,
  type Dividend,
  type PurchaseDateBalance,
  toUsd,
  truncateByCurrency,
} from '@app/common';
import {
  dividendBasisDate,
  multiplyShares,
  type SplitRatio,
} from '../security/stock-split.js';
import { dividendTax } from './dividend-tax.js';
import { sumDecimals } from './money.js';
import { quantityOn } from './purchase-basis.js';

/** 배당을 받을 권리가 있는 매수분 하나의 계좌와 수량 */
export type EntitledShares = { accountId: number; quantity: Decimal };

/** 배당 한 건에서 실제로 받는 수량과 금액 (금액은 종목 통화) */
export type DividendPayout = {
  /** 실제로 지급되는 매수분 */
  shares: EntitledShares[];
  quantity: Decimal;
  /** 세전 */
  amount: string;
  taxAmount: string;
  afterTaxAmount: string;
};

/** USD 배당 한 건의 계좌별 최소 지급액(세전). 이보다 작으면 그 계좌에는 지급되지 않은 것으로 본다 */
const MIN_USD_DIVIDEND = '0.01';

/**
 * 매수분 하나가 배당을 받을 권리가 있는지.
 * - 배당락일이 있으면: 매수일 < 배당락일 이고 (미매도 또는 매도일 >= 배당락일). 락일 당일 매수는 못 받고, 락일 당일 매도는 받는다
 * - 없으면(예전 행): 매수일 <= 기준일 이고 (미매도 또는 매도일 > 기준일)
 */
export const isEntitled = (
  p: Pick<PurchaseDateBalance, 'purchaseDate' | 'saleDate'>,
  dividend: Pick<Dividend, 'noticeDate' | 'exDividendDate'>,
): boolean => {
  const exDate = dividend.exDividendDate ?? null;
  return exDate
    ? p.purchaseDate < exDate && (p.saleDate === null || p.saleDate >= exDate)
    : p.purchaseDate <= dividend.noticeDate &&
        (p.saleDate === null || p.saleDate > dividend.noticeDate);
};

/** 배당을 받을 권리가 있는 매수분과 basisDate(기본: 주당 배당금의 기준 날짜) 주식 수 기준 수량 */
export const entitledShares = (
  purchases: PurchaseDateBalance[],
  dividend: Pick<Dividend, 'noticeDate' | 'exDividendDate'>,
  splits: readonly SplitRatio[],
  basisDate = dividendBasisDate(dividend),
): EntitledShares[] =>
  purchases
    .filter((purchase) => isEntitled(purchase, dividend))
    .map((purchase) => ({
      accountId: purchase.accountId,
      quantity: quantityOn(purchase, splits, basisDate),
    }));

/** 매수분들의 계좌별 수량 합 */
export const quantityByAccount = (
  shares: EntitledShares[],
): Map<number, Decimal> => {
  const quantities = new Map<number, Decimal>();
  for (const { accountId, quantity } of shares) {
    quantities.set(
      accountId,
      (quantities.get(accountId) ?? new Decimal(0)).plus(quantity),
    );
  }
  return quantities;
};

/**
 * 배당을 실제로 받는 매수분만 남긴다. 증권사는 계좌별로 지급하고 1센트 미만 USD 배당은 지급하지 않으므로,
 * USD는 계좌별 금액(주당 배당 × 그 계좌 수량, 버림)이 MIN_USD_DIVIDEND 미만인 계좌의 매수분을 뺀다. KRW는 그대로
 */
const paidShares = (
  entitled: EntitledShares[],
  perShare: Decimal.Value,
  currency: Currency.KRW | Currency.USD,
): EntitledShares[] => {
  if (currency !== Currency.USD) {
    return entitled;
  }
  const quantities = quantityByAccount(entitled);
  return entitled.filter(({ accountId }) =>
    new Decimal(
      toUsd(multiplyShares(quantities.get(accountId)!, perShare)),
    ).gte(MIN_USD_DIVIDEND),
  );
};

const sumQuantity = (shares: EntitledShares[]): Decimal =>
  sumDecimals(shares.map(({ quantity }) => quantity));

/**
 * 배당 한 건의 수령액 = 주당 배당금 × 지급되는 수량 (종목 통화로 버림). 받는 수량이 없으면 null.
 * 세금은 taxedAccountIds(일반 계좌) 수량에만 매기고, 비과세 배당(taxFree)이면 0
 */
export const dividendPayout = (
  entitled: EntitledShares[],
  perShare: Decimal.Value,
  currency: Currency.KRW | Currency.USD,
  { taxFree, taxedAccountIds }: {
    taxFree: boolean;
    taxedAccountIds: ReadonlySet<number>;
  },
): DividendPayout | null => {
  const shares = paidShares(entitled, perShare, currency);
  const quantity = sumQuantity(shares);
  if (quantity.lte(0)) {
    return null;
  }
  const amount = truncateByCurrency(multiplyShares(quantity, perShare), currency);
  const taxableQuantity = taxFree
    ? new Decimal(0)
    : sumQuantity(shares.filter(({ accountId }) => taxedAccountIds.has(accountId)));
  const taxAmount = dividendTax(multiplyShares(taxableQuantity, perShare), currency);
  return {
    shares,
    quantity,
    amount,
    taxAmount,
    afterTaxAmount: truncateByCurrency(
      new Decimal(amount).minus(taxAmount),
      currency,
    ),
  };
};
