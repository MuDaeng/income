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
});

it('배치 실패 문구에는 잡 이름만 있다', () => {
  expect(batchFailedMessage('us-daily-prices')).toEqual({
    title: '배치 실패',
    body: 'us-daily-prices 잡이 실패했습니다.',
    url: '/admin/batches',
  });
});
