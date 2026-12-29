import { Currency, SecurityType } from '@app/common';
import { isDomesticStock } from '../../src/security/domestic-stock.js';

describe('isDomesticStock', () => {
  it('KRW STOCK만 true, 미국 주식과 ETF·리츠·외국 법인 등은 false', () => {
    expect(isDomesticStock({ currency: Currency.KRW, type: SecurityType.STOCK })).toBe(true);
    expect(isDomesticStock({ currency: Currency.USD, type: SecurityType.STOCK })).toBe(false);
    for (const type of Object.values(SecurityType).filter((t) => t !== SecurityType.STOCK)) {
      expect(isDomesticStock({ currency: Currency.KRW, type })).toBe(false);
    }
  });
});
