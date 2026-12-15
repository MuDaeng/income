import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/restapi/current-user.decorator.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import {
  ExpenseSummaryResponse,
  ExpenseTransactionDto,
  ImportExpenseTransactionsResponse,
} from './dto/expense-transaction.dto.js';
import {
  type ExpenseSummaryQuery,
  expenseSummaryQuerySchema,
  type ExpenseTransactionIdParam,
  expenseTransactionIdParamSchema,
  type ExpenseTransactionListQuery,
  expenseTransactionListQuerySchema,
  type ImportExpenseTransactionsRequest,
  importExpenseTransactionsSchema,
  type UpdateExpenseTransactionRequest,
  updateExpenseTransactionSchema,
} from './dto/expense-transaction.schema.js';
import { ExpenseTransactionService } from './expense-transaction.service.js';

@ApiTags('expense')
@Controller('expense-transactions')
@UseGuards(AuthGuard('jwt'))
@ApiBearerAuth()
export class ExpenseTransactionController {
  constructor(
    private readonly expenseTransactionService: ExpenseTransactionService,
  ) {}

  @Post('import')
  @HttpCode(200)
  @ApiOperation({
    summary: 'from~to 기간의 지출 거래를 지우고 받은 거래로 다시 등록 (뱅크샐러드 엑셀을 프론트가 변환)',
  })
  @ApiOkResponse({ type: ImportExpenseTransactionsResponse })
  importTransactions(
    @CurrentUser() user: AuthUser,
    @Body({ schema: importExpenseTransactionsSchema })
    body: ImportExpenseTransactionsRequest,
  ): Promise<ImportExpenseTransactionsResponse> {
    return this.expenseTransactionService.importTransactions(user, body);
  }

  @Get()
  @ApiOperation({ summary: '연도(·월·종류)의 지출 거래 목록 (거래 일시 내림차순)' })
  @ApiOkResponse({ type: [ExpenseTransactionDto] })
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: expenseTransactionListQuerySchema })
    query: ExpenseTransactionListQuery,
  ): Promise<ExpenseTransactionDto[]> {
    return this.expenseTransactionService.list(user, query);
  }

  @Get('summary')
  @ApiOperation({
    summary: '연도의 월별·종류별 지출 합계와 세금 적립 월 지출 채우기 항목 (월평균)',
  })
  @ApiOkResponse({ type: ExpenseSummaryResponse })
  summary(
    @CurrentUser() user: AuthUser,
    @Query({ schema: expenseSummaryQuerySchema }) query: ExpenseSummaryQuery,
  ): Promise<ExpenseSummaryResponse> {
    return this.expenseTransactionService.summary(user, query);
  }

  @Patch(':id')
  @ApiOperation({ summary: '내 지출 거래의 종류 변경' })
  @ApiOkResponse({ type: ExpenseTransactionDto })
  updateKind(
    @CurrentUser() user: AuthUser,
    @Param({ schema: expenseTransactionIdParamSchema })
    param: ExpenseTransactionIdParam,
    @Body({ schema: updateExpenseTransactionSchema })
    body: UpdateExpenseTransactionRequest,
  ): Promise<ExpenseTransactionDto> {
    return this.expenseTransactionService.updateKind(user, param, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: '내 지출 거래 한 건 삭제 (같은 기간을 다시 import하면 다시 들어온다)',
  })
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: AuthUser,
    @Param({ schema: expenseTransactionIdParamSchema })
    param: ExpenseTransactionIdParam,
  ): Promise<void> {
    return this.expenseTransactionService.remove(user, param);
  }
}
