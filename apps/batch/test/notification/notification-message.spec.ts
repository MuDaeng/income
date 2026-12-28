import { Currency, NotificationType, type Security } from '@app/common';
import {
  batchFailedMessage,
  dividendMessage,
} from '../../src/notification/notification-message.js';

const security = (name: string, currency = Currency.KRW) =>
  ({ name, currency }) as Security;
const target = (exDividendDate: string | null, ...securities: Security[]) => ({
  userId: 1,
  securities,
  exDividendDate,
  amount: null,
});

describe('dividendMessage', () => {
  it('배당락일이 내일이면 내일, 아니면 날짜로 적는다', () => {
    expect(
      dividendMessage(NotificationType.EX_DIVIDEND, target('2026-12-29', security('가나전자')), '2026-12-28'),
    ).toEqual({
      title: '내일 배당락일',
      body: '가나전자. 배당을 받으려면 오늘까지 사서 보유해야 합니다.',
      url: '/dividends',
    });
    expect(
      dividendMessage(NotificationType.EX_DIVIDEND, target('2027-01-04', security('가나전자')), '2027-01-01').title,
    ).toBe('1월 4일(월) 배당락일');
  });

  it('미국 종목이 있으면 오늘 밤 미국장까지라고 적는다', () => {
    expect(
      dividendMessage(
        NotificationType.EX_DIVIDEND,
        target('2026-12-29', security('배당 ETF', Currency.USD)),
        '2026-12-28',
      ).body,
    ).toContain('(미국 종목은 오늘 밤 미국장까지)');
  });

  it('종목이 많으면 3개까지만 적고 나머지는 수로 줄인다. 지급은 예정이라고 쓴다', () => {
    const message = dividendMessage(
      NotificationType.DIVIDEND_PAID,
      target(null, ...['가', '나', '다', '라', '마'].map((name) => security(name))),
      '2026-12-28',
    );
    expect(message.title).toContain('예정');
    expect(message.body).toMatch(/^가, 나, 다 외 2종목\./);
  });

  it.each([
    ['국내+미국', '409', '8.523000', '11931', '세후 약 12,340원 (달러 배당 $8.52 포함). '],
    ['미국만', '0', '1234.565000', '1728391', '세후 약 1,728,391원 ($1,234.57). '],
    ['국내만', '12340', '0.000000', null, '세후 약 12,340원. '],
    ['환율 없음, 미국만', '0', '8.500000', null, '세후 약 $8.50. '],
    ['환율 없음, 국내+미국', '12340', '8.520000', null, '세후 약 12,340원과 $8.52. '],
    ['받을 금액 없음', '0', '0.000000', '0', ''],
  ])('맨 앞에 받을 금액을 적는다: %s', (_, krwAmount, usdAmount, usdKrwAmount, expected) => {
    const amount = { krwAmount, usdAmount, usdKrwAmount };
    const body = (type: NotificationType.EX_DIVIDEND | NotificationType.DIVIDEND_PAID) =>
      dividendMessage(type, { ...target('2026-12-29', security('애플')), amount }, '2026-12-28').body;
    expect(body(NotificationType.DIVIDEND_PAID)).toBe(
      `${expected}애플. 입금되는 날은 증권사에 따라 늦을 수 있습니다.`,
    );
    expect(body(NotificationType.EX_DIVIDEND)).toBe(
      `${expected && `지금 보유 수량이면 ${expected}`}애플. 배당을 받으려면 오늘까지 사서 보유해야 합니다.`,
    );
  });
});

it('배치 실패 문구에는 잡 이름만 있다', () => {
  expect(batchFailedMessage('us-daily-prices')).toEqual({
    title: '배치 실패',
    body: 'us-daily-prices 잡이 실패했습니다.',
    url: '/admin/batches',
  });
});
