import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  addYears,
  Currency,
  type Dividend,
  groupBy,
  type Security,
  toKrw,
  truncateByCurrency,
} from '@app/common';
import type { AuthUser } from '../auth/restapi/jwt.strategy.js';
import { DividendReader } from '../security/dividend.reader.js';
import { ExchangeRateReader } from '../security/exchange-rate.reader.js';
import { SecurityReader } from '../security/security.reader.js';
import { SecurityRefresher } from '../security/security.refresher.js';
import {
  convertPerShare,
  dividendBasisDate,
  formatShares,
  multiplyShares,
} from '../security/stock-split.js';
import { StockSplitReader } from '../security/stock-split.reader.js';
import { TaxFreeDividendReader } from '../security/tax-free-dividend.reader.js';
import { AccountReader } from '../user/account.reader.js';
import { needsRefresh } from './dividend-history.calculator.js';
import {
  dividendPayout,
  type EntitledShares,
  entitledShares,
  quantityByAccount,
} from './dividend-payout.js';
import {
  type DividendPayment,
  forecastEnd,
  projectDividends,
  type ProjectionExclusion,
} from './dividend-projection.js';
import { isTaxedAccount, isTaxFree } from './dividend-tax.js';
import { PurchaseReader } from './purchase.reader.js';

/** 주기 판정에 읽는 지난 배당 기간. 연배당도 지급이 조금 늦어진 해에 2회차가 들어가게 3년 */
const HISTORY_YEARS = 3;

export type DividendForecastInput = {
  /** 기준일(오늘). 지급일이 이 날보다 뒤인 배당만 넣는다 (당일까지는 배당 내역의 지급분) */
  today: string;
  /** 지급일의 끝(포함). forecastEnd(today)를 넘으면 그 날까지만 추정한다 */
  to: string;
  accountId?: number;
};

/** 예상 배당 한 건 중 계좌 하나의 몫 (세전) */
export type ForecastAccountShare = {
  accountId: number;
  /** 배당을 받을 때 과세되는지 (일반 계좌이고 비과세 지정 배당이 아님) */
  taxed: boolean;
  quantity: string;
  /** USD 환율이 없으면 null */
  krwAmount: string | null;
};

export type ForecastDividend = {
  security: Security;
  type: 'CONFIRMED' | 'ESTIMATED';
  /** 추정이면 예상일 */
  paymentDate: string;
  /** 추정이면 null */
  exDividendDate: string | null;
  dividendPerShare: string;
  quantity: string;
  /** 세전. USD 환율이 없으면 null */
  krwAmount: string | null;
  afterTaxKrwAmount: string | null;
  accounts: ForecastAccountShare[];
};

export type DividendForecast = {
  /** 지급일순 */
  items: ForecastDividend[];
  excluded: { security: Security; reason: ProjectionExclusion }[];
};

/** 앞으로 받을 배당 계산. GET /balance/dividend-forecast가 쓴다 */
@Injectable()
export class DividendForecastCalculator {
  constructor(
    private readonly purchaseReader: PurchaseReader,
    private readonly securityReader: SecurityReader,
    private readonly securityRefresher: SecurityRefresher,
    private readonly dividendReader: DividendReader,
    private readonly stockSplitReader: StockSplitReader,
    private readonly taxFreeDividendReader: TaxFreeDividendReader,
    private readonly accountReader: AccountReader,
    private readonly exchangeRateReader: ExchangeRateReader,
  ) {}

  /**
   * today 다음 날부터 to까지 지급될 배당. 오늘까지 지급된 배당은 DividendHistoryCalculator가 계산한다.
   * 1. 확정: 공시된 현금배당. 수량은 배당 내역과 같이 배당락일 기준 권리(entitledShares)라서
   *    락일이 지났으면 그때 보유분(이후 매도분 포함), 아직이면 현재 보유분이다
   * 2. 추정: 지금 보유한 종목만, 공시되지 않은 회차를 projectDividends로 만든다. 수량은 현재 보유분 중 예상 배당락일 전에 산 것
   * 3. 금액·세금은 배당 내역과 같은 dividendPayout, 비과세 지정은 (예상) 기준일로 판정. USD는 가장 최근 환율
   *
   * refresh: false면 원천 갱신 없이 저장된 배당만 쓴다
   */
  async calculate(
    authUser: AuthUser,
    { today, to, accountId }: DividendForecastInput,
    refresh = true,
  ): Promise<DividendForecast> {
    const purchases = groupBy(
      await this.purchaseReader.findByUser(authUser.id, accountId),
      (purchase) => purchase.securityId,
    );
    const securities = await this.securityReader.findSupportedByIds(
      [...purchases]
        .filter(([, rows]) => needsRefresh(rows, today))
        .map(([id]) => id),
    );
    if (refresh) {
      // 외부 API 한도 때문에 순서대로
      for (const security of securities) {
        await this.securityRefresher.refresh(security);
      }
    }

    const ids = securities.map(({ id }) => id);
    const dividends = groupBy(
      await this.dividendReader.findCashPaidBetween(
        ids,
        addYears(today, -HISTORY_YEARS),
        forecastEnd(today),
      ),
      ({ id }) => id,
    );
    const splits = await this.stockSplitReader.findBySecurityIds(ids);
    const taxFreeRanges = groupBy(
      await this.taxFreeDividendReader.findBySecurityIds(ids),
      ({ id }) => id,
    );
    const taxedAccountIds = new Set(
      (await this.accountReader.findByUser(authUser.id))
        .filter(({ accountType }) => isTaxedAccount(accountType))
        .map(({ id }) => id),
    );
    const usdRate = securities.some(({ currency }) => currency === Currency.USD)
      ? ((await this.exchangeRateReader.findUsdOnOrBefore(today))?.closingRate ?? null)
      : null;

    const forecast: DividendForecast = { items: [], excluded: [] };
    for (const security of securities) {
      const rows = purchases.get(security.id) ?? [];
      const securitySplits = splits.of(security.id);
      const securityDividends = dividends.get(security.id) ?? [];

      const add = (
        type: ForecastDividend['type'],
        dividend: DividendPayment,
        shares: EntitledShares[],
      ): void => {
        const item = toForecastDividend(security, type, dividend, shares, {
          taxFree: isTaxFree(
            taxFreeRanges.get(security.id) ?? [],
            dividend.noticeDate,
          ),
          taxedAccountIds,
          usdRate,
        });
        if (item && item.paymentDate <= to) {
          forecast.items.push(item);
        }
      };

      for (const dividend of securityDividends) {
        if (dividend.paymentDate > today) {
          add(
            'CONFIRMED',
            toPayment(dividend, new Decimal(dividend.amount)),
            entitledShares(rows, dividend, securitySplits),
          );
        }
      }

      const held = rows.filter(
        (row) => row.saleDate === null && row.purchaseDate <= today,
      );
      if (held.length === 0) {
        continue;
      }
      const { payments, excludedReason } = projectDividends(
        securityDividends
          .filter(({ special }) => !special)
          .map((dividend) =>
            toPayment(
              dividend,
              convertPerShare(
                dividend.amount,
                securitySplits,
                dividendBasisDate(dividend),
                today,
              ),
            ),
          ),
        today,
      );
      if (excludedReason) {
        forecast.excluded.push({ security, reason: excludedReason });
      }
      for (const payment of payments) {
        add('ESTIMATED', payment, entitledShares(held, payment, securitySplits, today));
      }
    }
    forecast.items.sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
    return forecast;
  }
}

const toPayment = (dividend: Dividend, perShare: Decimal): DividendPayment => ({
  paymentDate: dividend.paymentDate,
  noticeDate: dividend.noticeDate,
  exDividendDate: dividend.exDividendDate ?? null,
  perShare,
});

/** 배당 한 건의 예상 수령액. 받는 수량이 없으면 null */
const toForecastDividend = (
  security: Security,
  type: ForecastDividend['type'],
  { paymentDate, exDividendDate, perShare }: DividendPayment,
  entitled: EntitledShares[],
  { taxFree, taxedAccountIds, usdRate }: {
    taxFree: boolean;
    taxedAccountIds: ReadonlySet<number>;
    usdRate: string | null;
  },
): ForecastDividend | null => {
  const currency = security.currency as Currency.KRW | Currency.USD;
  const payout = dividendPayout(entitled, perShare, currency, {
    taxFree,
    taxedAccountIds,
  });
  if (!payout) {
    return null;
  }
  const inKrw = (amount: string): string | null => {
    if (currency === Currency.KRW) {
      return amount;
    }
    return usdRate && toKrw(new Decimal(amount).times(usdRate));
  };
  return {
    security,
    type,
    paymentDate,
    exDividendDate: type === 'CONFIRMED' ? exDividendDate : null,
    dividendPerShare: formatShares(perShare, currency),
    quantity: formatShares(payout.quantity, currency),
    krwAmount: inKrw(payout.amount),
    afterTaxKrwAmount: inKrw(payout.afterTaxAmount),
    accounts: [...quantityByAccount(payout.shares)].map(([accountId, quantity]) => ({
      accountId,
      taxed: !taxFree && taxedAccountIds.has(accountId),
      quantity: formatShares(quantity, currency),
      krwAmount: inKrw(
        truncateByCurrency(multiplyShares(quantity, perShare), currency),
      ),
    })),
  };
};
