import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MonthlyExpenseItem,
  TaxReserveContract,
  TaxReserveSetting,
  User,
} from '@app/common';
import { BalanceModule } from '../balance/balance.module.js';
import { UserModule } from '../user/user.module.js';
import { TaxReserveController } from './restapi/tax-reserve.controller.js';
import { TaxReserveService } from './restapi/tax-reserve.service.js';
import { TaxReserveContractWriter } from './tax-reserve-contract.writer.js';

/** 세금 적립 (종합소득세 적립·월 남는 돈 추정). 금융소득 합계에 BalanceModule의 DividendHistoryCalculator를 쓴다 */
@Module({
  imports: [
    BalanceModule,
    UserModule,
    TypeOrmModule.forFeature([
      TaxReserveSetting,
      TaxReserveContract,
      MonthlyExpenseItem,
      User,
    ]),
  ],
  controllers: [TaxReserveController],
  providers: [TaxReserveService, TaxReserveContractWriter],
})
export class TaxModule {}
