import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExpenseTransaction, User } from '@app/common';
import { ExpenseTransactionController } from './restapi/expense-transaction.controller.js';
import { ExpenseTransactionService } from './restapi/expense-transaction.service.js';

/** 지출 내역 (뱅크샐러드 가계부 지출 거래 저장·조회·월별 요약) */
@Module({
  imports: [TypeOrmModule.forFeature([ExpenseTransaction, User])],
  controllers: [ExpenseTransactionController],
  providers: [ExpenseTransactionService],
})
export class ExpenseModule {}
