import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QueryRunner } from 'typeorm';
import { databaseOptions } from '../../src/database.module.js';
import { Baseline1798383121848 } from '../../src/migration/1798383121848-baseline.js';
import { MIGRATIONS } from '../../src/migration/index.js';

const timestampOf = (name: string) => Number(name.slice(-13));

const queryRunner = (hasUserTable: boolean) => {
  const query = vi.fn().mockResolvedValue(undefined);
  const hasTable = vi.fn().mockResolvedValue(hasUserTable);
  return { query, runner: { query, hasTable } as unknown as QueryRunner };
};

describe('MIGRATIONS', () => {
  it('migration 폴더의 파일이 빠짐없이 시간순으로 들어 있다', () => {
    const files = readdirSync(resolve(import.meta.dirname, '../../src/migration'))
      .filter((file) => file !== 'index.ts')
      .map((file) => Number(file.slice(0, 13)))
      .sort((a, b) => a - b);

    expect(MIGRATIONS.map((migration) => timestampOf(migration.name))).toEqual(files);
  });

  it('앱은 엔티티로 스키마를 자동 변경하지 않는다', () => {
    const options = databaseOptions({
      host: 'localhost',
      port: 3306,
      username: 'user',
      password: 'password',
      database: 'income',
    });

    expect(options.synchronize).toBe(false);
    expect(options.migrations).toBe(MIGRATIONS);
  });
});

describe('Baseline', () => {
  it('테이블이 이미 있는 DB에서는 SQL을 실행하지 않는다', async () => {
    const { query, runner } = queryRunner(true);
    await new Baseline1798383121848().up(runner);
    expect(query).not.toHaveBeenCalled();
  });

  it('빈 DB에서는 테이블을 만든다', async () => {
    const { query, runner } = queryRunner(false);
    await new Baseline1798383121848().up(runner);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE `user`'));
  });

  it('되돌리기는 거절한다 (모든 테이블이 지워지므로)', async () => {
    await expect(new Baseline1798383121848().down()).rejects.toThrow('되돌릴 수 없습니다');
  });
});
