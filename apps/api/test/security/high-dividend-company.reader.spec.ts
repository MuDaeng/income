import type { Repository } from 'typeorm';
import type { HighDividendCompany } from '@app/common';
import { HighDividendCompanyReader } from '../../src/security/high-dividend-company.reader.js';

describe('HighDividendCompanyReader', () => {
  it('그 연도에 지정한 종목 id를 Set으로 돌려준다', async () => {
    const find = vi.fn().mockResolvedValue([{ securityId: 'KR7005930003' }, { securityId: 'KR7000660001' }]);
    const reader = new HighDividendCompanyReader({ find } as unknown as Repository<HighDividendCompany>);

    expect(await reader.findSecurityIds(2026)).toEqual(new Set(['KR7005930003', 'KR7000660001']));
    expect(find).toHaveBeenCalledWith({ select: { securityId: true }, where: { year: 2026 } });
  });
});
