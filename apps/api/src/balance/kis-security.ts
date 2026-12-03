import { fromKisOrderExchange, type Security } from '@app/common';

/**
 * KIS 주문체결 한 건의 종목. KIS 체결에는 ISIN이 없어 Security.symbol(Toss 표기로 바꾼 symbol)과 통화로 찾는다.
 * 같은 심볼·통화의 종목이 여럿이면(미국 거래소 간 중복 티커) KIS 거래소 코드(NASD·NYSE·AMEX)와 Security.market이
 * 같은 것을 고르고, 그래도 하나로 정해지지 않으면 undefined
 */
export const kisSecurityOf = (
  execution: { currency: string; exchange?: string | null },
  symbol: string,
  candidates: Security[],
): Security | undefined => {
  const matched = candidates.filter(
    (security) =>
      security.symbol === symbol && security.currency === execution.currency,
  );
  if (matched.length <= 1) {
    return matched[0];
  }
  const market = fromKisOrderExchange(execution.exchange);
  const byMarket = market
    ? matched.filter((security) => security.market === market)
    : [];
  return byMarket.length === 1 ? byMarket[0] : undefined;
};
