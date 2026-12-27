import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule, RequestLogModule } from '@app/common';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BalanceModule } from './balance/balance.module.js';
import { ExpenseModule } from './expense/expense.module.js';
import { NotificationModule } from './notification/notification.module.js';
import { THROTTLER_OPTIONS } from './rate-limit.js';
import { RequestIpMiddleware } from './request-ip.middleware.js';
import { RequestLogMiddleware } from './request-log.middleware.js';
import { SecurityModule } from './security/security.module.js';
import { TaxModule } from './tax/tax.module.js';
import { UserModule } from './user/user.module.js';

@Module({
  imports: [
    DatabaseModule,
    // 앱 전체 요청 속도 제한 (라우트별 한도는 @Throttle, 값은 rate-limit.ts)
    ThrottlerModule.forRoot(THROTTLER_OPTIONS),
    // 요청 기록(RequestLogMiddleware)의 저장
    RequestLogModule,
    AuthModule,
    AdminModule,
    BalanceModule,
    ExpenseModule,
    NotificationModule,
    SecurityModule,
    TaxModule,
    UserModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class ApiModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestIpMiddleware, RequestLogMiddleware)
      .forRoutes('*path');
  }
}
