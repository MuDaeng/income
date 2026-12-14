import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/restapi/current-user.decorator.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { TaxReserveResponse } from './dto/tax-reserve.dto.js';
import {
  type TaxReserveQuery,
  taxReserveQuerySchema,
  type UpdateTaxReserveRequest,
  updateTaxReserveSchema,
} from './dto/tax-reserve.schema.js';
import { TaxReserveService } from './tax-reserve.service.js';

@ApiTags('tax')
@Controller('tax-reserve')
export class TaxReserveController {
  constructor(private readonly taxReserveService: TaxReserveService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'year(생략 = 올해)의 세금 적립 설정·월 지출, 계약 목록과 그 해 종소세 적립·월 남는 돈 추정, 과세 배당 합계',
  })
  @ApiOkResponse({ type: TaxReserveResponse })
  getTaxReserve(
    @CurrentUser() user: AuthUser,
    @Query({ schema: taxReserveQuerySchema }) query: TaxReserveQuery,
  ): Promise<TaxReserveResponse> {
    return this.taxReserveService.getTaxReserve(user, query);
  }

  @Put()
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'year의 세금 적립 설정 저장과 그 연도 월 지출 목록·계약 목록 통째 교체 (응답은 body year 기준 GET과 같음)',
  })
  @ApiOkResponse({ type: TaxReserveResponse })
  updateTaxReserve(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateTaxReserveSchema }) body: UpdateTaxReserveRequest,
  ): Promise<TaxReserveResponse> {
    return this.taxReserveService.updateTaxReserve(user, body);
  }
}
