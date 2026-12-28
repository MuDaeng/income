import { Decimal } from 'decimal.js';
import {
  Currency,
  type DividendPayout,
  sumDecimals,
  toKrw,
  toUsd,
} from '@app/common';

/** 한 사용자가 받을 배당의 세후 합계. 받을 금액이 없는 통화는 0 */
export type DividendAmount = {
  /** 국내 종목 배당 합 (원) */
  krwAmount: string;
  /** 미국 종목 배당 합 (달러) */
  usdAmount: string;
  /** usdAmount의 원화 환산. 환율이 없으면 null */
  usdKrwAmount: string | null;
};

/** 배당 내역의 합계와 같게, 배당 한 건마다 원화로 환산해 버린 값을 더한다 */
export const sumPayouts = (
  payouts: (Pick<DividendPayout, 'afterTaxAmount'> & { currency: Currency })[],
  usdRate: string | null,
): DividendAmount => {
  const amountsIn = (target: Currency): string[] =>
    payouts
      .filter(({ currency }) => currency === target)
      .map(({ afterTaxAmount }) => afterTaxAmount);
  const usd = amountsIn(Currency.USD);
  return {
    krwAmount: toKrw(sumDecimals(amountsIn(Currency.KRW))),
    usdAmount: toUsd(sumDecimals(usd)),
    usdKrwAmount:
      usdRate === null
        ? null
        : toKrw(
            sumDecimals(
              usd.map((amount) => toKrw(new Decimal(amount).times(usdRate))),
            ),
          ),
  };
};
