import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MonthlyExpenseItem,
  TaxReserveContract,
  TaxReserveSetting,
  User,
} from '@app/common';
import { BalanceModule } from '../balance/balance.module.js';
import { SecurityModule } from '../security/security.module.js';
import { UserModule } from '../user/user.module.js';
import { TaxReserveController } from './restapi/tax-reserve.controller.js';
import { TaxReserveService } from './restapi/tax-reserve.service.js';
import { FinancialIncomeCalculator } from './financial-income.calculator.js';
import { TaxReserveContractWriter } from './tax-reserve-contract.writer.js';

/** 세금 적립 (종합소득세 적립·월 남는 돈 추정). 금융소득 합계와 연말 예상에 BalanceModule의 배당 Calculator를, 종목 유형에 SecurityModule을 쓴다 */
@Module({
  imports: [
    BalanceModule,
    SecurityModule,
    UserModule,
    TypeOrmModule.forFeature([
      TaxReserveSetting,
      TaxReserveContract,
      MonthlyExpenseItem,
      User,
    ]),
  ],
  controllers: [TaxReserveController],
  providers: [TaxReserveService, FinancialIncomeCalculator, TaxReserveContractWriter],
})
export class TaxModule {}
