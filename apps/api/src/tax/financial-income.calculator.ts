import { Injectable, Logger } from '@nestjs/common';
import {
  Currency,
  errorMessage,
  isTaxedAccount,
  sumDecimals,
  toKrw,
} from '@app/common';
import type { AuthUser } from '../auth/restapi/jwt.strategy.js';
import { DividendForecastCalculator } from '../balance/dividend-forecast.calculator.js';
import { DividendHistoryCalculator } from '../balance/dividend-history.calculator.js';
import type { DividendItemDto } from '../balance/restapi/dto/dividend-history.dto.js';
import { isDomesticStock } from '../security/domestic-stock.js';
import { HighDividendCompanyReader } from '../security/high-dividend-company.reader.js';
import { SecurityReader } from '../security/security.reader.js';
import { AccountReader } from '../user/account.reader.js';

/** 앞으로 받을 배당을 무엇으로 계산했는지 */
export enum ExpectedDividendBasis {
  /** 지난 연도라 예상할 배당이 없음 */
  NONE = 'NONE',
  /** 올해: 공시된 배당 + 지급 기록으로 추정한 배당 */
  FORECAST = 'FORECAST',
  /** 내년 이후: 공시된 배당만 */
  ANNOUNCED = 'ANNOUNCED',
  /** 올해지만 추정에 실패해 공시된 배당만 */
  FORECAST_FAILED = 'FORECAST_FAILED',
}

/** 과세 배당 묶음의 세전 원화 합계 */
export interface TaxedDividendSum {
  krwAmount: string;
  /** krwAmount 중 해외(USD) 배당 */
  foreignKrwAmount: string;
  /** krwAmount 중 국내 개별주식 배당 (배당가산 대상, isDomesticStock) */
  domesticStockKrwAmount: string;
  /** domesticStockKrwAmount 중 관리자가 그 해 고배당기업으로 지정한 종목의 배당 */
  highDividendKrwAmount: string;
  /** 환율이 없어 합계에서 빠진 배당이 있는지 */
  missingExchangeRate: boolean;
}

export interface FinancialIncome {
  /** 오늘까지 지급된 배당 */
  received: TaxedDividendSum;
  /** 공시된 지급 예정 배당 */
  announced: TaxedDividendSum;
  /** 내일부터 연말까지 받을 배당 (basis 기준) */
  expected: TaxedDividendSum;
  expectedBasis: ExpectedDividendBasis;
}

type TaxedDividend = {
  currency: Currency;
  krwAmount: string | null;
  domesticStock: boolean;
  highDividend: boolean;
};

/** 예상 배당을 기다리는 최대 시간. 넘으면 실패로 본다 (세금 적립 결과를 붙잡지 않도록) */
export const FORECAST_TIMEOUT_MS = 5_000;

/** 한 해의 과세 배당(일반 계좌, 비과세 지정 제외) 합계. 외부 갱신 없이 저장된 배당·환율만 쓴다 */
@Injectable()
export class FinancialIncomeCalculator {
  private readonly logger = new Logger(FinancialIncomeCalculator.name);

  constructor(
    private readonly dividendHistoryCalculator: DividendHistoryCalculator,
    private readonly dividendForecastCalculator: DividendForecastCalculator,
    private readonly accountReader: AccountReader,
    private readonly securityReader: SecurityReader,
    private readonly highDividendCompanyReader: HighDividendCompanyReader,
  ) {}

  /** today: 오늘(한국 시간). 이날까지의 지급분이 received, 다음 날부터가 expected */
  async calculate(authUser: AuthUser, year: number, today: string): Promise<FinancialIncome> {
    const highDividendIds = await this.highDividendCompanyReader.findSecurityIds(year);
    const { received, announced } = await this.history(authUser, year, highDividendIds);
    const currentYear = Number(today.slice(0, 4));
    if (year !== currentYear) {
      return {
        received,
        announced,
        expected: announced,
        expectedBasis:
          year < currentYear ? ExpectedDividendBasis.NONE : ExpectedDividendBasis.ANNOUNCED,
      };
    }
    try {
      return {
        received,
        announced,
        expected: await withTimeout(
          this.forecast(authUser, today, highDividendIds),
          FORECAST_TIMEOUT_MS,
        ),
        expectedBasis: ExpectedDividendBasis.FORECAST,
      };
    } catch (error) {
      this.logger.warn(`예상 배당 계산 실패, 공시된 배당만 사용: ${errorMessage(error)}`);
      return {
        received,
        announced,
        expected: announced,
        expectedBasis: ExpectedDividendBasis.FORECAST_FAILED,
      };
    }
  }

  /** 계좌를 섞으면 한 배당에 과세·비과세 계좌 몫이 합쳐지므로 일반 계좌마다 따로 계산한다 */
  private async history(authUser: AuthUser, year: number, highDividendIds: Set<string>) {
    const taxedAccounts = (await this.accountReader.findByUser(authUser.id)).filter(
      (account) => isTaxedAccount(account.accountType),
    );
    const received: DividendItemDto[] = [];
    const announced: DividendItemDto[] = [];
    for (const account of taxedAccounts) {
      const history = await this.dividendHistoryCalculator.calculate(
        authUser,
        { from: `${year}-01-01`, to: `${year}-12-31`, accountId: account.id },
        undefined,
        false,
      );
      received.push(...history.months.flatMap((month) => month.items));
      announced.push(...history.scheduled.items);
    }
    const domesticStockIds = new Set(
      (
        await this.securityReader.findByIds(
          [...received, ...announced].map(({ securityId }) => securityId),
        )
      )
        .filter(isDomesticStock)
        .map(({ id }) => id),
    );
    const taxed = (items: DividendItemDto[]): TaxedDividend[] =>
      items
        .filter((item) => !item.taxFree)
        .map(({ securityId, currency, krwAmount }) => ({
          currency,
          krwAmount,
          domesticStock: domesticStockIds.has(securityId),
          highDividend: domesticStockIds.has(securityId) && highDividendIds.has(securityId),
        }));
    return { received: sumOf(taxed(received)), announced: sumOf(taxed(announced)) };
  }

  private async forecast(
    authUser: AuthUser,
    today: string,
    highDividendIds: Set<string>,
  ): Promise<TaxedDividendSum> {
    const { items } = await this.dividendForecastCalculator.calculate(
      authUser,
      { today, to: `${today.slice(0, 4)}-12-31` },
      false,
    );
    return sumOf(
      items.flatMap(({ security, accounts }) =>
        accounts
          .filter(({ taxed }) => taxed)
          .map(({ krwAmount }) => ({
            currency: security.currency,
            krwAmount,
            domesticStock: isDomesticStock(security),
            highDividend: isDomesticStock(security) && highDividendIds.has(security.id),
          })),
      ),
    );
  }
}

const sumOf = (dividends: TaxedDividend[]): TaxedDividendSum => ({
  krwAmount: krwSum(dividends),
  foreignKrwAmount: krwSum(dividends.filter(({ currency }) => currency === Currency.USD)),
  domesticStockKrwAmount: krwSum(dividends.filter(({ domesticStock }) => domesticStock)),
  highDividendKrwAmount: krwSum(dividends.filter(({ highDividend }) => highDividend)),
  missingExchangeRate: dividends.some(({ krwAmount }) => krwAmount === null),
});

const krwSum = (dividends: TaxedDividend[]): string =>
  toKrw(sumDecimals(dividends.map(({ krwAmount }) => krwAmount)));

/** promise가 ms 안에 끝나지 않으면 오류. 늦게 끝난 결과나 오류는 버린다 */
const withTimeout = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${ms}ms 안에 끝나지 않았습니다.`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};
