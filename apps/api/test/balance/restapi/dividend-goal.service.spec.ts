import type { Repository } from 'typeorm';
import type { DividendGoal } from '@app/common';
import { DividendGoalService } from '../../../src/balance/restapi/dividend-goal.service.js';

const USER = { id: 7, rules: [] };

describe('DividendGoalService', () => {
  const repository = { findOneBy: vi.fn(), upsert: vi.fn(), delete: vi.fn() };
  const service = new DividendGoalService(repository as unknown as Repository<DividendGoal>);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('저장된 목표를 정수 문자열로, 없으면 null로 돌려준다', async () => {
    repository.findOneBy.mockResolvedValueOnce({ userId: 7, monthlyAmount: '1000000.000000' });
    await expect(service.getDividendGoal(USER)).resolves.toEqual({ monthlyAmount: '1000000' });
    expect(repository.findOneBy).toHaveBeenCalledWith({ userId: 7 });

    repository.findOneBy.mockResolvedValueOnce(null);
    await expect(service.getDividendGoal(USER)).resolves.toEqual({ monthlyAmount: null });
  });

  it('목표를 저장한다', async () => {
    await expect(
      service.updateDividendGoal(USER, { monthlyAmount: '500000' }),
    ).resolves.toEqual({ monthlyAmount: '500000' });
    expect(repository.upsert).toHaveBeenCalledWith(
      [{ userId: 7, monthlyAmount: '500000', updatedIp: null }],
      ['userId'],
    );
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('null이면 내 목표만 지운다', async () => {
    await expect(
      service.updateDividendGoal(USER, { monthlyAmount: null }),
    ).resolves.toEqual({ monthlyAmount: null });
    expect(repository.delete).toHaveBeenCalledWith({ userId: 7 });
    expect(repository.upsert).not.toHaveBeenCalled();
  });
});
