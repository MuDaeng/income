import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DividendGoal, toKrw, upsertInChunks } from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import type { DividendGoalResponse } from './dto/dividend-goal.dto.js';
import type { UpdateDividendGoalRequest } from './dto/dividend-goal.schema.js';

@Injectable()
export class DividendGoalService {
  constructor(
    @InjectRepository(DividendGoal)
    private readonly dividendGoalRepository: Repository<DividendGoal>,
  ) {}

  async getDividendGoal(authUser: AuthUser): Promise<DividendGoalResponse> {
    const goal = await this.dividendGoalRepository.findOneBy({
      userId: authUser.id,
    });
    return { monthlyAmount: goal && toKrw(goal.monthlyAmount) };
  }

  /** 월 배당 목표 저장. null이면 목표를 지운다 */
  async updateDividendGoal(
    authUser: AuthUser,
    { monthlyAmount }: UpdateDividendGoalRequest,
  ): Promise<DividendGoalResponse> {
    if (monthlyAmount === null) {
      await this.dividendGoalRepository.delete({ userId: authUser.id });
    } else {
      await upsertInChunks(
        this.dividendGoalRepository,
        [{ userId: authUser.id, monthlyAmount }],
        ['userId'],
      );
    }
    return { monthlyAmount };
  }
}
