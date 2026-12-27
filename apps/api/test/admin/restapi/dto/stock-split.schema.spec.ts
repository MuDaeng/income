import {
  registerStockSplitSchema,
  stockSplitKeySchema,
} from '../../../../src/admin/restapi/dto/stock-split.schema.js';

const body = {
  securityId: 'KR7005930003',
  effectiveDate: '2018-05-04',
  ratioFrom: '1',
  ratioTo: '50',
};

describe('registerStockSplitSchema', () => {
  it('종목 id의 앞뒤 공백을 지우고, 소수 비율과 1:1(무효화)도 받는다', () => {
    expect(
      registerStockSplitSchema.parse({ ...body, securityId: ' KR7005930003 ' }),
    ).toEqual(body);
    for (const ratio of [
      { ratioFrom: '1', ratioTo: '1' },
      { ratioFrom: '1.5', ratioTo: '1.000001' },
    ]) {
      expect(registerStockSplitSchema.safeParse({ ...body, ...ratio }).success).toBe(true);
    }
  });

  it('비율이 0 이하·숫자 아님·소수 7자리 이상·15자 이상이거나 날짜·종목이 틀리면 실패', () => {
    for (const wrong of [
      { ratioFrom: '0' },
      { ratioTo: '-1' },
      { ratioTo: 'abc' },
      { ratioTo: 10 },
      { ratioTo: '0.0000001' },
      { ratioTo: '1'.repeat(15) },
      { effectiveDate: '2018-5-4' },
      { securityId: ' ' },
    ]) {
      expect(registerStockSplitSchema.safeParse({ ...body, ...wrong }).success).toBe(false);
    }
  });
});

describe('stockSplitKeySchema', () => {
  it('securityId와 effectiveDate가 모두 필요하다', () => {
    const { securityId, effectiveDate } = body;
    expect(stockSplitKeySchema.parse({ securityId, effectiveDate })).toEqual({ securityId, effectiveDate });
    expect(stockSplitKeySchema.safeParse({ securityId }).success).toBe(false);
    expect(stockSplitKeySchema.safeParse({ effectiveDate }).success).toBe(false);
  });
});
