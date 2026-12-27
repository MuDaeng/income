import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { allEntities } from '../src/schema-migrator.js';

const COMMON = resolve(import.meta.dirname, '../../../libs/common/src');

it('allEntities는 libs/common의 @Entity를 빠짐없이 담는다 (빠지면 그 테이블을 지우는 SQL이 나온다)', () => {
  const entityFiles = readdirSync(COMMON, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.entity.ts'))
    .filter((file) => /^@Entity\(/m.test(readFileSync(join(COMMON, file), 'utf8')));

  expect(entityFiles.length).toBeGreaterThan(0);
  expect(allEntities()).toHaveLength(entityFiles.length);
});
