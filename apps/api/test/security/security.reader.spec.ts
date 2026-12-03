import { In } from 'typeorm';
import { Currency, type Security } from '@app/common';
import { SecurityReader } from '../../src/security/security.reader.js';

describe('SecurityReader', () => {
  const securityRepository = { findBy: vi.fn() };
  const reader = new SecurityReader(securityRepository as never);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('findByIds: 중복 id는 한 번만 조회한다', async () => {
    securityRepository.findBy.mockResolvedValue([{ id: 'A' }]);

    await expect(reader.findByIds(['A', 'A', 'B'])).resolves.toEqual([{ id: 'A' }]);
    expect(securityRepository.findBy).toHaveBeenCalledWith({ id: In(['A', 'B']) });
  });

  it('findByIds: id가 없으면 조회하지 않고 []', async () => {
    await expect(reader.findByIds([])).resolves.toEqual([]);
    expect(securityRepository.findBy).not.toHaveBeenCalled();
  });

  it('findSupportedByIds: KRW·USD 종목만 ISIN 오름차순으로 돌려준다', async () => {
    securityRepository.findBy.mockResolvedValue([
      { id: 'US2', currency: Currency.USD },
      { id: 'JP1', currency: 'JPY' },
      { id: 'KR1', currency: Currency.KRW },
    ] as Security[]);

    const result = await reader.findSupportedByIds(new Set(['US2', 'JP1', 'KR1']).keys());

    expect(result.map((s) => s.id)).toEqual(['KR1', 'US2']);
  });
});
