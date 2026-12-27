import {
  addDays,
  Currency,
  NotificationType,
  parseIsoDate,
  type PushMessage,
} from '@app/common';
import type {
  DividendNotificationTarget,
  DividendNotificationType,
} from './dividend-notification.calculator.js';

/** 본문에 이름을 적는 종목 수. 나머지는 '외 n종목' */
const MAX_NAMES = 3;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 배당 알림 문구. 잠금 화면에 보이므로 종목 이름만 쓰고 금액·수량은 넣지 않는다 */
export const dividendMessage = (
  type: DividendNotificationType,
  { securities, exDividendDate }: DividendNotificationTarget,
  today: string,
): PushMessage => {
  const names = namesOf(securities.map(({ name }) => name));
  switch (type) {
    case NotificationType.EX_DIVIDEND: {
      const day =
        exDividendDate === addDays(today, 1)
          ? '내일'
          : dayLabel(exDividendDate!);
      const us = securities.some(({ currency }) => currency === Currency.USD)
        ? ' (미국 종목은 오늘 밤 미국장까지)'
        : '';
      return {
        title: `${day} 배당락일`,
        body: `${names}. 배당을 받으려면 오늘까지 사서 보유해야 합니다${us}.`,
        url: '/dividends',
      };
    }
    case NotificationType.DIVIDEND_PAID:
      // 실제 입금을 확인한 것이 아니므로 '예정'
      return {
        title: '오늘 배당 지급 예정',
        body: `${names}. 입금되는 날은 증권사에 따라 늦을 수 있습니다.`,
        url: '/dividends',
      };
    case NotificationType.DIVIDEND_CUT:
      return {
        title: '배당 감소 공시',
        body: `${names}. 새로 공시된 주당 배당이 이전보다 줄었습니다.`,
        url: '/dividends',
      };
  }
};

/** 배치 실패 문구. 오류 원문에는 내부 정보가 있을 수 있어 잡 이름만 쓴다 */
export const batchFailedMessage = (jobName: string): PushMessage => ({
  title: '배치 실패',
  body: `${jobName} 잡이 실패했습니다.`,
  url: '/admin/batches',
});

const namesOf = (names: string[]): string => {
  const rest = names.length - MAX_NAMES;
  return `${names.slice(0, MAX_NAMES).join(', ')}${rest > 0 ? ` 외 ${rest}종목` : ''}`;
};

/** '1월 4일(월)' */
const dayLabel = (isoDate: string): string => {
  const [, month, day] = isoDate.split('-').map(Number);
  return `${month}월 ${day}일(${WEEKDAYS[parseIsoDate(isoDate).getUTCDay()]})`;
};
