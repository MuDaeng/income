import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TaxReserveContract } from '@app/common';
import { TaxReserveContractWriter } from '../../src/tax/tax-reserve-contract.writer.js';

/** 고용·산재보험료 없는 계약 */
const NO_INSURANCE = { employmentInsurance: '0', industrialAccidentInsurance: '0' };

describe('TaxReserveContractWriter', () => {
  const contractRepository = {
    delete: vi.fn(),
    insert: vi.fn(),
  };

  const build = async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaxReserveContractWriter,
        { provide: getRepositoryToken(TaxReserveContract), useValue: contractRepository },
      ],
    }).compile();
    return moduleRef.get(TaxReserveContractWriter);
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('replaceYear', () => {
    it('그 연도 계약만 지우고 다시 넣는다', async () => {
      const writer = await build();

      await writer.replaceYear(1, 2026, [
        { start: '2026-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
        { start: '2026-01', end: '2026-06', monthlyAmount: '3700000', ...NO_INSURANCE },
      ]);

      expect(contractRepository.delete).toHaveBeenCalledWith({ userId: 1, year: 2026 });
      expect(contractRepository.insert).toHaveBeenCalledWith([
        { userId: 1, year: 2026, start: '2026-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
        { userId: 1, year: 2026, start: '2026-01', end: '2026-06', monthlyAmount: '3700000', ...NO_INSURANCE },
      ]);
    });
  });
});
