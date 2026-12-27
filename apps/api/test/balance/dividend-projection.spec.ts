import { Decimal } from 'decimal.js';
import { addDays, monthsBetween } from '@app/common';
import {
  type DividendPayment,
  forecastEnd,
  forecastStart,
  projectDividends,
} from '../../src/balance/dividend-projection.js';

/** [지급일, 주당 배당] 목록 → 지급 기록 (배당락일·기준일은 지급일 5일 전) */
const payments = (...rows: [string, number][]): DividendPayment[] =>
  rows.map(([paymentDate, amount]) => ({
    paymentDate,
    noticeDate: addDays(paymentDate, -5),
    exDividendDate: addDays(paymentDate, -5),
    perShare: new Decimal(amount),
  }));

/** 2025-01부터 count개월 동안 매달 day일(없으면 말일) 지급 */
const monthly = (count: number, day: number, amount = 100) =>
  payments(
    ...Array.from({ length: count }, (_, i): [string, number] => {
      const lastDay = new Date(Date.UTC(2025, i + 1, 0)).getUTCDate();
      return [
        new Date(Date.UTC(2025, i, Math.min(day, lastDay))).toISOString().slice(0, 10),
        amount,
      ];
    }),
  );

const project = (known: DividendPayment[], today: string) => {
  const { payments: projected, excludedReason } = projectDividends(known, today);
  return {
    excludedReason,
    rows: projected.map((p) => [p.paymentDate, p.perShare.toNumber()]),
    dates: projected.map((p) => p.paymentDate),
  };
};

/** all 중 today + announcedDays까지 알려졌을 때 이번 달 1일부터의 지급일 (기록 + 추정) */
const windowDates = (all: DividendPayment[], today: string, announcedDays = 0): string[] => {
  const known = all.filter((p) => p.paymentDate <= addDays(today, announcedDays));
  return [
    ...known.map((p) => p.paymentDate).filter((date) => date >= forecastStart(today)),
    ...project(known, today).dates,
  ];
};

/** 2026-06-01 ~ 2027-07-31의 모든 날 */
const EVERY_DAY = Array.from({ length: 426 }, (_, i) => addDays('2026-06-01', i));

describe('forecastStart, forecastEnd', () => {
  it('이번 달 1일 ~ 11개월 뒤 달의 말일', () => {
    expect(forecastStart('2026-12-28')).toBe('2026-12-01');
    expect(forecastEnd('2026-12-28')).toBe('2027-11-30');
    expect(forecastEnd('2027-01-01')).toBe('2027-12-31');
    expect(forecastEnd('2027-01-31')).toBe('2027-12-31');
    expect(forecastEnd('2027-03-31')).toBe('2028-02-29');
  });
});

describe('projectDividends', () => {
  it('이번 달에 이미 지급됐으면 다음 달부터 11번, 아직이면 이번 달부터 12번이다 (연도 경계)', () => {
    const paid = project(monthly(24, 15), '2026-12-28').dates;
    expect(paid).toHaveLength(11);
    expect([paid[0], paid.at(-1)]).toEqual(['2027-01-15', '2027-11-15']);

    const unpaid = project(monthly(23, 15), '2026-12-10').dates;
    expect(unpaid).toHaveLength(12);
    expect([unpaid[0], unpaid.at(-1)]).toEqual(['2026-12-15', '2027-11-15']);
  });

  it('오늘 지급된 회차는 기록이므로 오늘 날짜로 다시 추정하지 않는다', () => {
    expect(project(monthly(24, 15), '2026-12-15').dates[0]).toBe('2027-01-15');
  });

  it.each([1, 5, 15, 28, 29, 30, 31])(
    '매달 %i일(없으면 말일) 지급이면 어느 날 봐도 12개 달에 한 번씩이다 (20일 앞까지 공시된 경우도)',
    (day) => {
      const all = monthly(36, day);
      for (const today of EVERY_DAY) {
        const months = monthsBetween(
          forecastStart(today).slice(0, 7),
          forecastEnd(today).slice(0, 7),
        );
        for (const announcedDays of [0, 20]) {
          expect([
            today,
            ...windowDates(all, today, announcedDays).map((date) => date.slice(0, 7)),
          ]).toEqual([today, ...months]);
        }
      }
    },
  );

  it('지급일이 월말과 월초를 오가도 어느 날 봐도 모두 12번이다', () => {
    // 매달 1일 기준 −3 ~ +3일
    const all = payments(
      ...Array.from({ length: 36 }, (_, i): [string, number] => [
        addDays(new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 10), ((i * 5) % 7) - 3),
        100,
      ]),
    );
    for (const today of EVERY_DAY) {
      const dates = windowDates(all, today);
      expect([today, dates.length]).toEqual([today, 12]);
      expect(dates.at(-1)! <= forecastEnd(today)).toBe(true);
    }
  });

  it('분기배당은 지급 간격이 고르지 않아도(4·5·8·11월) 어느 날 봐도 4번이다', () => {
    const all = payments(
      ...[2025, 2026, 2027].flatMap((year): [string, number][] => [
        [`${year}-04-08`, 760], [`${year}-05-29`, 220], [`${year}-08-31`, 220], [`${year}-11-30`, 220],
      ]),
    );
    for (const today of EVERY_DAY) {
      const months = windowDates(all, today).map((date) => date.slice(5, 7));
      expect([today, ...months.toSorted()]).toEqual([today, '04', '05', '08', '11']);
    }
  });

  it('지급일이 매달 며칠씩 달라도 어느 날 봐도 모두 12번이다', () => {
    const days = [19, 18, 18, 17, 19, 17, 17, 19, 17, 17, 18, 17];
    const all = payments(
      ...Array.from({ length: 36 }, (_, i): [string, number] => [
        new Date(Date.UTC(2025, i, days[(i * 5) % 12])).toISOString().slice(0, 10),
        100,
      ]),
    );
    for (const today of EVERY_DAY) {
      const dates = windowDates(all, today);
      expect([today, dates.length]).toEqual([today, 12]);
      expect(dates.at(-1)! <= forecastEnd(today)).toBe(true);
    }
  });

  it('공시된 회차가 덮는 만큼 추정 회차를 줄인다', () => {
    // 2026-12-15까지 지급, 2027-01-15는 공시됨
    const { dates } = project(monthly(25, 15), '2026-12-28');
    expect(dates).toHaveLength(10);
    expect(dates[0]).toBe('2027-02-15');
    expect(dates.at(-1)).toBe('2027-11-15');
  });

  it('공시된 지급일이 평소보다 늦어도 같은 회차를 1년 뒤에 한 번 더 넣지 않는다', () => {
    const known = [...monthly(23, 17), ...payments(['2026-12-20', 100])];
    const { dates } = project(known, '2026-12-18');
    expect(dates).toHaveLength(11);
    expect(dates.at(-1)).toBe('2027-11-17');
  });

  it.each([29, 30, 31])('말일 근처(%i일) 월배당은 2월을 지나도 원래 날짜로 돌아온다', (day) => {
    // 1년치가 안 되는 기록: 2025-09 ~ 2026-02
    const { dates } = project(monthly(14, day).slice(8), '2026-03-01');
    expect(dates).toHaveLength(12);
    expect(dates.slice(0, 3)).toEqual([
      `2026-03-${day}`,
      `2026-04-${Math.min(day, 30)}`,
      `2026-05-${day}`,
    ]);
    expect(dates.at(-1)).toBe('2027-02-28');
  });

  it('월배당 금액은 최근 5회의 중앙값: 한 번 튄 금액은 무시하고 바뀐 수준은 따라간다', () => {
    const amounts = (values: number[]) =>
      monthly(24, 15).map((p, i) => ({
        ...p,
        perShare: new Decimal(values[i - 24 + values.length] ?? 30),
      }));
    expect(project(amounts([30, 31, 29, 300, 30]), '2026-12-28').rows[0][1]).toBe(30);
    expect(project(amounts([29, 29, 60, 60, 60]), '2026-12-28').rows[5][1]).toBe(60);
  });

  it('분기배당은 4번, 회차마다 금액·간격이 다르면 지난해 같은 회차를 따른다', () => {
    const known = payments(
      ['2025-04-15', 660], ['2025-05-30', 200], ['2025-08-29', 200], ['2025-11-28', 200],
      ['2026-04-08', 760], ['2026-05-29', 220], ['2026-08-31', 220], ['2026-11-30', 220],
    );
    expect(project(known, '2026-12-28').rows).toEqual([
      ['2027-04-08', 760], ['2027-05-29', 220], ['2027-08-31', 220], ['2027-11-30', 220],
    ]);
  });

  it('분기배당이 계속 인상되거나 한 번에 크게 오르면 지난해 금액이 아니라 최근 금액을 쓴다', () => {
    const known = payments(
      ['2025-12-26', 0.01], ['2026-04-01', 0.01], ['2026-06-26', 0.25],
      ['2026-10-01', 0.25], ['2026-12-23', 0.25],
    );
    // 12월 지급분은 이번 달 기록이라 나머지 3번
    expect(project(known, '2026-12-28').rows.map(([, amount]) => amount)).toEqual([
      0.25, 0.25, 0.25,
    ]);
  });

  it('반기배당은 2번, 간격이 고르지 않아도(4월·8월) 지난해 날짜와 금액을 따른다', () => {
    const known = payments(
      ['2025-04-20', 500], ['2025-08-20', 100], ['2026-04-20', 550], ['2026-08-20', 120],
    );
    expect(project(known, '2026-12-28').rows).toEqual([['2027-04-20', 550], ['2027-08-20', 120]]);
  });

  it('연배당은 1번, 최근 금액', () => {
    const known = payments(['2025-04-20', 500], ['2026-04-17', 600]);
    expect(project(known, '2026-12-28').rows).toEqual([['2027-04-17', 600]]);
    // 지급된 달에는 그 기록이 1번이라 추정하지 않고, 다음 달부터 내년 회차를 추정한다
    expect(project(known, '2026-04-18').rows).toEqual([]);
    expect(project(known, '2026-05-01').rows).toEqual([['2027-04-17', 600]]);
  });

  it('이력이 1년 미만이면 관찰된 간격으로 추정한다', () => {
    const quarterly = project(payments(['2026-06-15', 100], ['2026-09-15', 110]), '2026-10-01');
    expect(quarterly.dates).toEqual(['2026-12-15', '2027-03-15', '2027-06-15', '2027-09-15']);
    expect(project(monthly(3, 10), '2025-04-01').dates).toHaveLength(12);
  });

  it('회차가 1번뿐이면 UNKNOWN_CYCLE, 기록이 없으면 이유 없이 비어 있다', () => {
    expect(project(payments(['2026-09-15', 100]), '2026-10-01')).toEqual({
      excludedReason: 'UNKNOWN_CYCLE', rows: [], dates: [],
    });
    expect(project([], '2026-10-01').excludedReason).toBeNull();
  });

  it('지급월이 바뀌면 새 지급월에서 주기만큼씩 이어 간다', () => {
    const known = payments(
      ['2025-03-15', 100], ['2025-06-15', 100], ['2025-09-15', 100], ['2025-12-15', 100],
      ['2026-03-15', 100], ['2026-06-15', 100], ['2026-08-15', 100], ['2026-11-15', 100],
    );
    expect(project(known, '2026-12-28').dates).toEqual([
      '2027-02-15', '2027-05-15', '2027-08-15', '2027-11-15',
    ]);
  });

  it('분기배당에서 월배당으로 바뀌면 월 간격이 3번 이어진 뒤 12번으로 본다', () => {
    const known = payments(
      ['2025-12-15', 300], ['2026-03-15', 300], ['2026-06-15', 300],
      ['2026-09-15', 100], ['2026-10-15', 100], ['2026-11-15', 100], ['2026-12-15', 100],
    );
    expect(project(known, '2027-01-01').dates).toHaveLength(12);
  });

  it('주배당은 7일 간격으로 52번', () => {
    const known = payments(...Array.from({ length: 10 }, (_, i): [string, number] => [
      addDays('2026-10-02', 7 * i), 0.1,
    ]));
    // 12월 4일 지급분은 이번 달 기록
    const { dates } = project(known, '2026-12-06');
    expect(dates).toHaveLength(51);
    expect(dates[0]).toBe('2026-12-11');
  });

  it('주기로 볼 수 없는 횟수면 지난 1년 지급을 1년 뒤로 옮긴다', () => {
    const known = payments(
      ['2025-09-01', 1], ['2025-12-09', 2], ['2026-04-21', 4], ['2026-05-01', 3],
      ['2026-07-01', 4], ['2026-09-01', 2],
    );
    expect(project(known, '2026-10-01').rows).toEqual([
      ['2026-12-09', 2], ['2027-04-21', 4], ['2027-05-01', 3], ['2027-07-01', 4], ['2027-09-01', 2],
    ]);
  });

  it('주기의 2배 넘게 지급이 없으면 PAYMENT_STOPPED', () => {
    // 마지막 지급 2025-12-15
    expect(project(monthly(12, 15), '2026-02-13').excludedReason).toBeNull();
    expect(project(monthly(12, 15), '2026-02-15').excludedReason).toBe('PAYMENT_STOPPED');
    // 공시된 지급 예정이 있으면 끊긴 것이 아니다
    expect(
      project([...monthly(12, 15), ...payments(['2026-03-15', 100])], '2026-02-20').excludedReason,
    ).toBeNull();
  });

  it('예상일이 조금 지난 회차는 내일로, 주기의 절반 넘게 지난 회차는 건너뛴다', () => {
    // 2025-12-15 다음은 2026-01-15
    const late = project(monthly(12, 15), '2026-01-20').dates;
    expect(late).toHaveLength(12);
    expect(late.slice(0, 2)).toEqual(['2026-01-21', '2026-02-15']);
    const skipped = project(monthly(12, 15), '2026-02-05').dates;
    expect(skipped).toHaveLength(12);
    expect(skipped[0]).toBe('2026-02-15');
    expect(skipped.at(-1)).toBe('2027-01-15');
  });

  it('추정 배당락일·기준일은 근거 회차의 지급일과의 간격을 유지한다', () => {
    const [first] = projectDividends(monthly(24, 15), '2026-12-28').payments;
    expect(first).toMatchObject({ exDividendDate: '2027-01-10', noticeDate: '2027-01-10' });
  });
});
