import { updateSaleSchema } from '../../../../src/balance/restapi/dto/update-sale.schema.js';

const base = {
  securityId: ' US0378331005 ',
  purchaseDate: '2026-11-05',
  sequence: 1,
  salePrice: '250.5',
};
const paths = (value: object) =>
  updateSaleSchema.safeParse(value).error?.issues.map((issue) => issue.path) ?? [];

describe('updateSaleSchema', () => {
  it('saleExchangeRate는 생략·null·양수, salePrice는 null·양수를 받는다', () => {
    expect(updateSaleSchema.parse(base)).toEqual({ ...base, securityId: 'US0378331005' });
    expect(paths({ ...base, salePrice: null, saleExchangeRate: null })).toEqual([]);
    expect(paths({ ...base, saleExchangeRate: '1400' })).toEqual([]);
  });

  it('salePrice를 생략하면 거절한다 (추정으로 되돌리려면 null을 명시)', () => {
    const { salePrice: _, ...rest } = base;
    expect(paths(rest)).toEqual([['salePrice']]);
  });

  it.each(['0', 'abc', '-1'])('%s는 거절한다', (value) => {
    expect(paths({ ...base, salePrice: value })).toEqual([['salePrice']]);
    expect(paths({ ...base, saleExchangeRate: value })).toEqual([['saleExchangeRate']]);
  });
});
