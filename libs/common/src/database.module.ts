import { Module } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, type DataSourceOptions } from 'typeorm';
import {
    addTransactionalDataSource,
    deleteDataSourceByName,
} from 'typeorm-transactional';
import { RequestIpSubscriber } from './base/request-ip.subscriber.js';
import { dbConfig } from './config/db.config.js';
import { MIGRATIONS } from './migration/index.js';

/**
 * @Transactional()이 쓸 DataSource를 등록한다.
 * 연결에 실패하면 @nestjs/typeorm이 factory를 다시 불러 새 DataSource를 만드는데, 이전 시도의 등록이 남아 있으면
 * addTransactionalDataSource가 "already added"로 throw해 실제 연결 오류(Access denied, SSL 거부 등)를 가리고
 * 재시도도 계속 실패한다. 연결에 실패한 이전 DataSource는 쓰이지 않으므로 지우고 새것으로 바꾼다
 */
export const registerTransactionalDataSource = (
    options: DataSourceOptions,
): DataSource => {
    deleteDataSourceByName('default');
    return addTransactionalDataSource(new DataSource(options));
};

/** DB 접속 옵션. 앱(DatabaseModule)과 migration 앱이 같은 설정으로 접속한다 */
export const databaseOptions = (db: ConfigType<typeof dbConfig>) => ({
    type: 'mysql' as const,
    ...db,
    // DB 서버 time_zone(+09:00)과 맞춤: mysql2가 TIMESTAMP/DATETIME 값을 Node 서버 시간대(EC2는 UTC)가 아닌 KST로 해석·전송
    timezone: '+09:00',
    // 스키마는 migration으로만 바꾼다 (엔티티 실수로 운영 컬럼이 지워지지 않게)
    synchronize: false,
    migrations: MIGRATIONS,
});

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [dbConfig] }),
        TypeOrmModule.forRootAsync({
            inject: [dbConfig.KEY],
            useFactory: (db: ConfigType<typeof dbConfig>) => ({
                ...databaseOptions(db),
                // 운영은 배포가 앱을 다시 띄우기 전에 migration 앱으로 한 번 실행한다. 로컬은 기동할 때 밀린 것을 실행한다
                migrationsRun: process.env.NODE_ENV !== 'production',
                autoLoadEntities: true,
                subscribers: [RequestIpSubscriber],
            }),
            // @Transactional()이 이 DataSource를 쓰도록 등록 (연결 재시도 때마다 새로 등록)
            dataSourceFactory: async (options) =>
                registerTransactionalDataSource(options!),
        }),
    ],
})
export class DatabaseModule {}
