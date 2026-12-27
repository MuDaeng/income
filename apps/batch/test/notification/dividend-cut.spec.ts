import { Decimal } from 'decimal.js';
import { addDays, addMonths } from '@app/common';
import { type DividendRound, isDividendCut } from '../../src/notification/dividend-cut.js';

/** start부터 months개월 간격의 회차들 */
const rounds = (start: string, months: number, amounts: number[]): DividendRound[] =>
  amounts.map((amount, i) => ({
    paymentDate: addMonths(start, i * months),
    perShare: new Decimal(amount),
  }));

/** 마지막 회차가 새로 공시됐을 때의 판정 */
const cut = (all: DividendRound[]) => isDividendCut(all.slice(0, -1), all.at(-1)!);

describe('isDividendCut', () => {
  describe('월배당 (최근 5회 중 가장 적은 금액과 비교)', () => {
    const monthly = (...amounts: number[]) => cut(rounds('2026-01-15', 1, amounts));

    it.each([
      ['10% 줄면 감소', [100, 100, 100, 100, 100, 90], true],
      ['10% 미만이면 아님', [100, 100, 100, 100, 100, 91], false],
      ['오르면 아님', [100, 100, 100, 100, 100, 120], false],
      ['매달 흔들리는 금액의 범위 안이면 직전보다 많이 줄어도 아님', [100, 70, 120, 80, 130, 72], false],
      ['흔들리는 금액이라도 최근 최저보다 10% 이상 적으면 감소', [100, 70, 120, 80, 130, 60], true],
      ['줄어든 뒤 같은 금액이 이어지면 다시 알리지 않음', [100, 100, 100, 100, 100, 60, 60], false],
      ['줄어든 뒤 또 줄면 다시 감소', [100, 100, 100, 100, 100, 60, 50], true],
      ['기록이 5회보다 적으면 판단하지 않음', [100, 100, 100, 100, 50], false],
    ])('%s', (_, amounts, expected) => {
      expect(monthly(...amounts)).toBe(expected);
    });
  });

  describe('분기배당', () => {
    const quarterly = (...amounts: number[]) => cut(rounds('2025-03-20', 3, amounts));

    it.each([
      ['고른 금액이 10% 이상 줄면 감소', [10, 10, 10, 10, 10, 8], true],
      ['올해 올렸다가 예전 금액으로 내리면 직전 회차와 비교해 감소', [10, 10, 12, 12, 12, 10], true],
      ['결산배당만 큰 종목의 다음 분기는 아님', [30, 10, 10, 10, 30, 10], false],
      ['결산배당이 지난해 결산배당보다 줄면 감소', [30, 10, 10, 10, 20], true],
      ['한 번 줄인 뒤 같은 금액이 이어지면 다시 알리지 않음', [10, 10, 10, 10, 8, 8], false],
      ['계절성이 있어도 줄인 회차에 한 번만 알림', [10, 10, 10, 30, 5, 5], false],
      ['지난해 기록이 없으면 판단하지 않음', [10, 10, 5], false],
    ])('%s', (_, amounts, expected) => {
      expect(quarterly(...amounts)).toBe(expected);
    });
  });

  it('4·5·8·11월처럼 간격이 고르지 않아도 지난해 같은 회차와 비교한다', () => {
    const year = (y: number, amounts: number[]): DividendRound[] =>
      ['04-17', '05-20', '08-20', '11-20'].slice(0, amounts.length).map((day, i) => ({
        paymentDate: `${y}-${day}`,
        perShare: new Decimal(amounts[i]),
      }));
    const last = year(2025, [500, 360, 360, 360]);
    expect(cut([...last, ...year(2026, [500, 360])])).toBe(false);
    expect(cut([...last, ...year(2026, [400])])).toBe(true);
  });

  it('분기배당에서 월배당으로 바뀐 첫 달은 비교할 회차가 없어 알리지 않는다', () => {
    const quarterly = rounds('2025-03-20', 3, [30, 30, 30, 30, 30, 30, 30, 30]);
    const first = { paymentDate: '2027-01-20', perShare: new Decimal(10) };
    expect(isDividendCut(quarterly, first)).toBe(false);
  });

  it('연배당은 지난해와 비교하고, 기록이 없거나 한 번뿐이면 판단하지 않는다', () => {
    expect(cut(rounds('2024-04-20', 12, [1000, 1000, 800]))).toBe(true);
    expect(cut(rounds('2025-04-20', 12, [1000, 1000]))).toBe(false);
    expect(cut(rounds('2026-04-20', 12, [1000]))).toBe(false);
  });

  it('지급일만 며칠 바뀌어 같은 회차가 한 번 더 저장돼도 감소가 아니다', () => {
    const known = rounds('2025-03-20', 3, [10, 10, 10, 10, 10]);
    const moved = { ...known.at(-1)!, paymentDate: addDays(known.at(-1)!.paymentDate, 3) };
    expect(isDividendCut(known, moved)).toBe(false);
  });
});
