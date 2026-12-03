import { bulkRegisterBalanceKisSchema } from '../../../../src/balance/restapi/dto/bulk-register-balance-kis.schema.js';

/** trgetter GET /tr/kis 응답의 체결 한 건 그대로 */
const execution = {
  market: 'OVERSEAS',
  orderDate: '2026-01-05',
  orderTime: '223000',
  orderNo: '0000054321',
  side: 'SELL',
  symbol: 'AAPL',
  name: '애플',
  exchange: 'NASD',
  currency: 'USD',
  orderQuantity: '2',
  executedQuantity: '2',
  executedPrice: '190.5',
  executedAmount: '381',
};

describe('bulkRegisterBalanceKisSchema', () => {
  it('trgetter 응답의 계좌 원소를 그대로 받고, 쓰지 않는 키는 버린다', () => {
    const result = bulkRegisterBalanceKisSchema.safeParse({
      accountNo: '12345678-01',
      transactionList: [execution],
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      accountNo: '12345678-01',
      transactionList: [
        {
          market: 'OVERSEAS',
          orderDate: '2026-01-05',
          orderNo: '0000054321',
          side: 'SELL',
          symbol: 'AAPL',
          exchange: 'NASD',
          currency: 'USD',
          executedQuantity: '2',
          executedPrice: '190.5',
        },
      ],
    });
  });

  it('accountId는 양의 정수, 모르는 side·market 값도 받는다', () => {
    expect(
      bulkRegisterBalanceKisSchema.safeParse({
        accountId: 3,
        transactionList: [{ ...execution, side: 'NEW_SIDE', market: 'ETC' }],
      }).success,
    ).toBe(true);
    expect(
      bulkRegisterBalanceKisSchema.safeParse({
        accountId: 0,
        transactionList: [execution],
      }).success,
    ).toBe(false);
  });

  it('체결 수량·가격은 null을 받고, 부호·숫자 아닌 값은 거부한다', () => {
    const parse = (overrides: object) =>
      bulkRegisterBalanceKisSchema.safeParse({
        transactionList: [{ ...execution, ...overrides }],
      }).success;

    expect(parse({ executedQuantity: null, executedPrice: null })).toBe(true);
    expect(parse({ executedQuantity: '-1' })).toBe(false);
    expect(parse({ executedPrice: 'abc' })).toBe(false);
  });

  it('주문일 형식이 틀리거나, 종목 코드가 비었거나, 체결내역이 비면 거부한다', () => {
    expect(
      bulkRegisterBalanceKisSchema.safeParse({
        transactionList: [{ ...execution, orderDate: '20260105' }],
      }).success,
    ).toBe(false);
    expect(
      bulkRegisterBalanceKisSchema.safeParse({
        transactionList: [{ ...execution, symbol: ' ' }],
      }).success,
    ).toBe(false);
    expect(
      bulkRegisterBalanceKisSchema.safeParse({ transactionList: [] }).success,
    ).toBe(false);
  });
});
