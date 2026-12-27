import { Injectable, NotFoundException } from '@nestjs/common';
import { addMonths, groupBy, monthsBetween, todayInSeoul, toKrw } from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import {
  DividendForecastCalculator,
  type ForecastDividend,
} from '../dividend-forecast.calculator.js';
import { forecastEnd } from '../dividend-projection.js';
import { sumDecimals } from '../money.js';
import type {
  DividendForecastItemDto,
  DividendForecastResponse,
} from './dto/dividend-forecast.dto.js';
import type { DividendForecastRequest } from './dto/dividend-forecast.schema.js';

const MONTHS = 12;

@Injectable()
export class DividendForecastService {
  constructor(
    private readonly dividendForecastCalculator: DividendForecastCalculator,
  ) {}

  /**
   * 오늘부터 1년(오늘 ~ 1년 뒤 전날)의 예상 배당을 이번 달부터 12개월로 묶는다.
   * 1일이 아니면 그 1년은 13번째 달 앞부분까지 걸치므로, 그 지급분은 마지막 달에 넣는다
   * (이번 달에는 정말 이번 달에 남은 배당만 보이고, 월배당은 합해서 12번이 된다)
   */
  async getDividendForecast(
    authUser: AuthUser,
    { accountId }: DividendForecastRequest,
  ): Promise<DividendForecastResponse> {
    const fromDate = todayInSeoul();
    const toDate = forecastEnd(fromDate);
    const forecast = await this.dividendForecastCalculator.calculate(authUser, {
      today: fromDate,
      to: toDate,
      accountId,
    });
    const items = forecast.items.map(toItemDto);

    const from = fromDate.slice(0, 7);
    const to = addMonths(`${from}-01`, MONTHS - 1).slice(0, 7);
    const byMonth = groupBy(items, ({ paymentDate }) => {
      const month = paymentDate.slice(0, 7);
      return month > to ? to : month;
    });
    const total = summarize(items);
    return {
      from,
      to,
      fromDate,
      toDate,
      months: monthsBetween(from, to).map((month) => {
        const monthItems = byMonth.get(month) ?? [];
        return { month, ...summarize(monthItems), items: monthItems };
      }),
      total,
      afterTaxMonthlyAverage: toKrw(
        sumDecimals([total.afterTaxKrwAmount]).dividedBy(MONTHS),
      ),
      excludedSecurities: forecast.excluded.map(({ security, reason }) => ({
        securityId: security.id,
        symbol: security.symbol,
        name: security.name,
        reason,
      })),
    };
  }
}

const toItemDto = ({
  security,
  type,
  paymentDate,
  exDividendDate,
  dividendPerShare,
  quantity,
  krwAmount,
  afterTaxKrwAmount,
}: ForecastDividend): DividendForecastItemDto => {
  if (krwAmount === null || afterTaxKrwAmount === null) {
    throw new NotFoundException('오늘 이전의 USD 환율 정보가 없습니다.');
  }
  return {
    securityId: security.id,
    symbol: security.symbol,
    name: security.name,
    currency: security.currency,
    type,
    paymentDate,
    exDividendDate,
    dividendPerShare,
    quantity,
    krwAmount,
    afterTaxKrwAmount,
  };
};

const summarize = (items: DividendForecastItemDto[]) => {
  const sumOf = (type: ForecastDividend['type']) =>
    sumDecimals(
      items.filter((item) => item.type === type).map((item) => item.krwAmount),
    );
  const confirmed = sumOf('CONFIRMED');
  const estimated = sumOf('ESTIMATED');
  return {
    confirmedKrwAmount: toKrw(confirmed),
    estimatedKrwAmount: toKrw(estimated),
    krwAmount: toKrw(confirmed.plus(estimated)),
    afterTaxKrwAmount: toKrw(
      sumDecimals(items.map((item) => item.afterTaxKrwAmount)),
    ),
  };
};
