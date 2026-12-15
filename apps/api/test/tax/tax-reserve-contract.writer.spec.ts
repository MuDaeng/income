import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { In, IsNull } from 'typeorm';
import { TaxReserveContract } from '@app/common';
import { TaxReserveContractWriter } from '../../src/tax/tax-reserve-contract.writer.js';

/** 고용·산재보험료 없는 계약 */
const NO_INSURANCE = { employmentInsurance: '0', industrialAccidentInsurance: '0' };

describe('TaxReserveContractWriter', () => {
  const contractRepository = {
    find: vi.fn(),
    update: vi.fn(),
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

  describe('fillMissingYears (연도별 저장 전 계약의 year 채우기)', () => {
    it('year가 null인 계약을 시작 월의 연도별로 묶어 채운다. 연도를 넘는 계약은 시작 연도', async () => {
      contractRepository.find.mockResolvedValue([
        { id: 1, start: '2025-01' },
        { id: 2, start: '2025-10' },
        { id: 3, start: '2026-01' },
      ]);
      const writer = await build();

      expect(await writer.fillMissingYears()).toBe(3);

      expect(contractRepository.find).toHaveBeenCalledWith({
        select: { id: true, start: true },
        where: { year: IsNull() },
      });
      expect(contractRepository.update.mock.calls).toEqual([
        [{ id: In([1, 2]), year: IsNull() }, { year: 2025 }],
        [{ id: In([3]), year: IsNull() }, { year: 2026 }],
      ]);
    });

    it('채울 행이 없으면 아무것도 바꾸지 않는다 (다시 기동해도 안전)', async () => {
      contractRepository.find.mockResolvedValue([]);
      const writer = await build();

      expect(await writer.fillMissingYears()).toBe(0);
      expect(contractRepository.update).not.toHaveBeenCalled();
    });

    it('api 기동 때 실행된다', async () => {
      contractRepository.find.mockResolvedValue([{ id: 1, start: '2025-03' }]);
      const writer = await build();

      await writer.onApplicationBootstrap();

      expect(contractRepository.update).toHaveBeenCalledWith(
        { id: In([1]), year: IsNull() },
        { year: 2025 },
      );
    });
  });

  describe('replaceYear', () => {
    it('그 연도 계약만 지우고 배열 순서대로 넣는다', async () => {
      const writer = await build();

      await writer.replaceYear(1, 2026, [
        { start: '2026-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE },
        { start: '2026-01', end: '2026-06', monthlyAmount: '3700000', ...NO_INSURANCE },
      ]);

      expect(contractRepository.delete).toHaveBeenCalledWith({ userId: 1, year: 2026 });
      expect(contractRepository.insert).toHaveBeenCalledWith([
        { userId: 1, year: 2026, start: '2026-07', end: null, monthlyAmount: '4500000', ...NO_INSURANCE, sortOrder: 0 },
        { userId: 1, year: 2026, start: '2026-01', end: '2026-06', monthlyAmount: '3700000', ...NO_INSURANCE, sortOrder: 1 },
      ]);
    });
  });
});
