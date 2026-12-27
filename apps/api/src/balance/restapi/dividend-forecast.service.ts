import { Injectable, NotFoundException } from '@nestjs/common';
import { groupBy, monthsBetween, type Security, todayInSeoul, toKrw } from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { SecurityReader } from '../../security/security.reader.js';
import {
  DividendForecastCalculator,
  type ForecastDividend,
} from '../dividend-forecast.calculator.js';
import { DividendHistoryCalculator } from '../dividend-history.calculator.js';
import { forecastEnd, forecastStart } from '../dividend-projection.js';
import { sumDecimals } from '../money.js';
import type {
  DividendForecastItemDto,
  DividendForecastResponse,
  DividendForecastType,
} from './dto/dividend-forecast.dto.js';
import type { DividendForecastRequest } from './dto/dividend-forecast.schema.js';

@Injectable()
export class DividendForecastService {
  constructor(
    private readonly dividendForecastCalculator: DividendForecastCalculator,
    private readonly dividendHistoryCalculator: DividendHistoryCalculator,
    private readonly securityReader: SecurityReader,
  ) {}

  /**
   * 이번 달 1일부터 달력으로 12개월의 배당을 월별로 묶는다. 오늘까지 지급된 배당은 배당 내역 그대로(PAID, 이미 판 종목 포함),
   * 내일부터는 DividendForecastCalculator의 확정·추정이라 두 쪽에 같은 배당이 들어가지 않는다
   */
  async getDividendForecast(
    authUser: AuthUser,
    { accountId }: DividendForecastRequest,
  ): Promise<DividendForecastResponse> {
    const today = todayInSeoul();
    const fromDate = forecastStart(today);
    const toDate = forecastEnd(today);
    const forecast = await this.dividendForecastCalculator.calculate(authUser, {
      today,
      to: toDate,
      accountId,
    });
    const items = [
      // 원천 갱신은 바로 위 예상 계산이 했다
      ...(await this.paidItems(authUser, fromDate, today, accountId)),
      ...forecast.items.map((item) => ({
        ...securityFields(item.security),
        type: item.type,
        paymentDate: item.paymentDate,
        exDividendDate: item.exDividendDate,
        dividendPerShare: item.dividendPerShare,
        quantity: item.quantity,
        ...krwAmounts(item),
      })),
    ];

    const from = fromDate.slice(0, 7);
    const to = toDate.slice(0, 7);
    const months = monthsBetween(from, to);
    const byMonth = groupBy(items, ({ paymentDate }) => paymentDate.slice(0, 7));
    const total = summarize(items);
    return {
      from,
      to,
      fromDate,
      toDate,
      months: months.map((month) => {
        const monthItems = byMonth.get(month) ?? [];
        return { month, ...summarize(monthItems), items: monthItems };
      }),
      total,
      afterTaxMonthlyAverage: toKrw(
        sumDecimals([total.afterTaxKrwAmount]).dividedBy(months.length),
      ),
      excludedSecurities: forecast.excluded.map(({ security, reason }) => ({
        securityId: security.id,
        symbol: security.symbol,
        name: security.name,
        reason,
      })),
    };
  }

  /** [from, today]에 지급된 배당. GET /balance/dividends와 같은 금액, 지급일순 */
  private async paidItems(
    authUser: AuthUser,
    from: string,
    today: string,
    accountId?: number,
  ): Promise<DividendForecastItemDto[]> {
    const { months } = await this.dividendHistoryCalculator.calculate(
      authUser,
      { from, to: today, accountId },
      undefined,
      false,
    );
    const paid = months.flatMap(({ items }) => items);
    const securities = new Map(
      (await this.securityReader.findByIds(paid.map((item) => item.securityId))).map(
        (security) => [security.id, security],
      ),
    );
    return paid.map((item) => ({
      ...securityFields(securities.get(item.securityId)!),
      type: 'PAID',
      paymentDate: item.paymentDate,
      exDividendDate: item.exDividendDate,
      dividendPerShare: item.perShareAmount,
      quantity: item.quantity,
      ...krwAmounts(item),
    }));
  }
}

const securityFields = ({ id, symbol, name, currency }: Security) => ({
  securityId: id,
  symbol,
  name,
  currency,
});

const krwAmounts = ({
  krwAmount,
  afterTaxKrwAmount,
}: Pick<ForecastDividend, 'krwAmount' | 'afterTaxKrwAmount'>) => {
  if (krwAmount === null || afterTaxKrwAmount === null) {
    throw new NotFoundException('배당 환산에 쓸 USD 환율 정보가 없습니다.');
  }
  return { krwAmount, afterTaxKrwAmount };
};

const summarize = (items: DividendForecastItemDto[]) => {
  const sumOf = (type: DividendForecastType) =>
    toKrw(
      sumDecimals(
        items.filter((item) => item.type === type).map((item) => item.krwAmount),
      ),
    );
  return {
    paidKrwAmount: sumOf('PAID'),
    confirmedKrwAmount: sumOf('CONFIRMED'),
    estimatedKrwAmount: sumOf('ESTIMATED'),
    krwAmount: toKrw(sumDecimals(items.map((item) => item.krwAmount))),
    afterTaxKrwAmount: toKrw(
      sumDecimals(items.map((item) => item.afterTaxKrwAmount)),
    ),
  };
};
