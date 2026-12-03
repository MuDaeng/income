import { bulkRegisterBalanceKiwoomSchema } from '../../../../src/balance/restapi/dto/bulk-register-balance-kiwoom.schema.js';

/** trgetter GET /tr/kiwoom 응답의 거래 한 건 그대로 */
const transaction = {
  market: 'DOMESTIC',
  tradeDate: '2026-01-06',
  executionDate: '2026-01-02',
  tradeNo: '000000001',
  side: 'SELL',
  symbol: '005930',
  isinCode: 'KR7005930003',
  name: '삼성전자',
  exchange: null,
  currency: 'KRW',
  quantity: '1',
  price: '56900',
  amount: '56900',
  commission: '0',
  tax: '102',
  netAmount: '56798',
};

describe('bulkRegisterBalanceKiwoomSchema', () => {
  it('trgetter 응답의 계좌 원소를 그대로 받고, 쓰지 않는 키는 버린다', () => {
    const result = bulkRegisterBalanceKiwoomSchema.safeParse({
      accountNo: '0123456789',
      transactionList: [transaction],
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      accountNo: '0123456789',
      transactionList: [
        {
          market: 'DOMESTIC',
          tradeDate: '2026-01-06',
          executionDate: '2026-01-02',
          tradeNo: '000000001',
          side: 'SELL',
          symbol: '005930',
          isinCode: 'KR7005930003',
          quantity: '1',
          price: '56900',
        },
      ],
    });
  });

  it('미국 거래처럼 체결일·ISIN·매매 구분이 null이어도 받고, 모르는 side 값도 받는다', () => {
    expect(
      bulkRegisterBalanceKiwoomSchema.safeParse({
        accountId: 3,
        transactionList: [
          { ...transaction, market: 'US', executionDate: null, isinCode: null, side: null },
          { ...transaction, side: '입고' },
        ],
      }).success,
    ).toBe(true);
    expect(
      bulkRegisterBalanceKiwoomSchema.safeParse({
        accountId: 0,
        transactionList: [transaction],
      }).success,
    ).toBe(false);
  });

  it('수량·단가는 null을 받고, 부호·숫자 아닌 값은 거부한다', () => {
    const parse = (overrides: object) =>
      bulkRegisterBalanceKiwoomSchema.safeParse({
        transactionList: [{ ...transaction, ...overrides }],
      }).success;

    expect(parse({ quantity: null, price: null })).toBe(true);
    expect(parse({ quantity: '-1' })).toBe(false);
    expect(parse({ price: 'abc' })).toBe(false);
  });

  it('날짜 형식이 틀리거나 거래내역이 비면 거부한다', () => {
    const parse = (body: object) =>
      bulkRegisterBalanceKiwoomSchema.safeParse(body).success;

    expect(parse({ transactionList: [{ ...transaction, tradeDate: '20260106' }] })).toBe(false);
    expect(parse({ transactionList: [{ ...transaction, executionDate: '20260102' }] })).toBe(false);
    expect(parse({ transactionList: [] })).toBe(false);
  });
});
