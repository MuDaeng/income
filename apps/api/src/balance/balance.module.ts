import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Dividend,
  DividendGoal,
  PurchaseDateBalance,
  Security,
  User,
  UserBalance,
} from '@app/common';
import { SecurityModule } from '../security/security.module.js';
import { UserModule } from '../user/user.module.js';
import { BalanceController } from './restapi/balance.controller.js';
import { BalanceService } from './restapi/balance.service.js';
import { CapitalGainsService } from './restapi/capital-gains.service.js';
import { DividendForecastCalculator } from './dividend-forecast.calculator.js';
import { DividendForecastService } from './restapi/dividend-forecast.service.js';
import { DividendGoalController } from './restapi/dividend-goal.controller.js';
import { DividendGoalService } from './restapi/dividend-goal.service.js';
import { DividendHistoryCalculator } from './dividend-history.calculator.js';
import { DividendHistoryService } from './restapi/dividend-history.service.js';
import { DividendMetricsService } from './restapi/dividend-metrics.service.js';
import { MonthlyBalanceService } from './restapi/monthly-balance.service.js';
import { PeriodReturnService } from './restapi/period-return.service.js';
import { PurchaseRateReader } from './purchase-rate.reader.js';
import { PurchaseReader } from './purchase.reader.js';
import { PurchaseWriter } from './purchase.writer.js';
import { SaleReader } from './sale.reader.js';

@Module({
  imports: [
    SecurityModule,
    UserModule,
    TypeOrmModule.forFeature([
      PurchaseDateBalance,
      UserBalance,
      User,
      Security,
      Dividend,
      DividendGoal,
    ]),
  ],
  controllers: [BalanceController, DividendGoalController],
  providers: [
    BalanceService,
    CapitalGainsService,
    DividendForecastService,
    DividendGoalService,
    DividendHistoryService,
    DividendMetricsService,
    PeriodReturnService,
    MonthlyBalanceService,
    PurchaseReader,
    PurchaseRateReader,
    PurchaseWriter,
    SaleReader,
    DividendHistoryCalculator,
    DividendForecastCalculator,
  ],
  exports: [DividendHistoryCalculator, DividendForecastCalculator],
})
export class BalanceModule {}
