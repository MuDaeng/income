import { writeFile } from 'node:fs/promises';
import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { dbConfig, errorMessage } from '@app/common';
import { migrationSource, toKebabCase } from './migration-source.js';
import {
  createMigrationDataSource,
  schemaDifference,
} from './schema-migrator.js';

const logger = new Logger('Migration');

/**
 * DB migration 실행 앱.
 * - 인자 없음: 밀린 migration을 실행하고, 스키마가 엔티티와 같은지 확인한다 (배포 때 앱을 다시 띄우기 전)
 * - `--check`: 실행하지 않고 밀린 migration과 스키마 차이만 확인한다
 * - `--generate <Name>`: 스키마 차이로 migration 파일을 만든다 (먼저 밀린 migration을 실행해 둘 것)
 * 실패하거나 차이가 남으면 종료 코드 1 → 배포가 멈추고 기존 앱이 계속 돈다
 */
async function bootstrap(): Promise<boolean> {
  const [command, name] = process.argv.slice(2);
  if (command !== undefined && !['--check', '--generate'].includes(command)) {
    throw new Error(`알 수 없는 인자: ${command}`);
  }
  if (command === '--generate' && !/^[A-Z][A-Za-z0-9]*$/.test(name ?? '')) {
    throw new Error('이름을 PascalCase로 적어 주세요. 예: npm run migration:generate -- AddStockSplit');
  }

  const app = await NestFactory.createApplicationContext(
    ConfigModule.forRoot({ load: [dbConfig] }),
  );
  const dataSource = createMigrationDataSource(app.get(dbConfig.KEY));
  try {
    await dataSource.initialize();
    if (command === undefined) {
      const executed = await dataSource.runMigrations({ transaction: 'each' });
      logger.log(
        `실행한 migration: ${executed.map((migration) => migration.name).join(', ') || '없음'}`,
      );
    } else if (await dataSource.showMigrations()) {
      logger.error('실행하지 않은 migration이 있습니다. npm run migration:run');
      return false;
    }

    const difference = await schemaDifference(dataSource);
    if (command === '--generate') {
      if (difference.up.length === 0) {
        logger.warn('스키마 차이가 없어 만들지 않았습니다.');
        return true;
      }
      const timestamp = Date.now();
      const path = `libs/common/src/migration/${timestamp}-${toKebabCase(name)}.ts`;
      await writeFile(path, migrationSource(name, timestamp, difference));
      logger.log(`${path} 생성. SQL을 확인하고 migration/index.ts의 MIGRATIONS에 추가하세요.`);
      return true;
    }
    if (difference.up.length > 0) {
      logger.error(`DB 스키마가 엔티티와 다릅니다:\n${difference.up.join('\n')}`);
      return false;
    }
    logger.log('DB 스키마가 엔티티와 같습니다.');
    return true;
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
    await app.close();
  }
}

try {
  process.exitCode = (await bootstrap()) ? 0 : 1;
} catch (error) {
  logger.error(errorMessage(error), error instanceof Error ? error.stack : undefined);
  process.exitCode = 1;
}
