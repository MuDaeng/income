import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/restapi/current-user.decorator.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { DividendGoalService } from './dividend-goal.service.js';
import { DividendGoalResponse } from './dto/dividend-goal.dto.js';
import {
  type UpdateDividendGoalRequest,
  updateDividendGoalSchema,
} from './dto/dividend-goal.schema.js';

@ApiTags('balance')
@Controller('dividend-goal')
export class DividendGoalController {
  constructor(private readonly dividendGoalService: DividendGoalService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: '월 배당 목표 조회 (세후, 원화). 목표가 없으면 null' })
  @ApiOkResponse({ type: DividendGoalResponse })
  getDividendGoal(@CurrentUser() user: AuthUser): Promise<DividendGoalResponse> {
    return this.dividendGoalService.getDividendGoal(user);
  }

  @Put()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: '월 배당 목표 저장. null이면 목표 삭제' })
  @ApiOkResponse({ type: DividendGoalResponse })
  updateDividendGoal(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateDividendGoalSchema }) body: UpdateDividendGoalRequest,
  ): Promise<DividendGoalResponse> {
    return this.dividendGoalService.updateDividendGoal(user, body);
  }
}
