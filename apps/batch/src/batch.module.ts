import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import {
  BatchHistoryModule,
  DatabaseModule,
  RequestLogModule,
  SecurityImportModule,
  TokenModule,
} from '@app/common';
import { BatchJobs } from './scheduler/batch.jobs.js';

/** 일배치 앱 루트 (HTTP 없음). 잡은 scheduler/의 BatchJobs(@Cron) */
@Module({
  imports: [
    DatabaseModule,
    ScheduleModule.forRoot(),
    SecurityImportModule,
    TokenModule,
    BatchHistoryModule,
    RequestLogModule,
  ],
  providers: [BatchJobs],
})
export class BatchModule {}
