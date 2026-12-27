/** migration 한 개를 이루는 SQL */
export interface MigrationSql {
  up: string[];
  down: string[];
}

const queryLines = (queries: string[]): string =>
  queries
    .map((query) => `    await queryRunner.query(${JSON.stringify(query)});`)
    .join('\n');

/**
 * migration 파일 내용. TypeORM은 name 끝의 13자리 밀리초로 실행 순서를 정한다.
 * @param name PascalCase 이름 (예: AddStockSplit)
 */
export const migrationSource = (
  name: string,
  timestamp: number,
  { up, down }: MigrationSql,
): string => `import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ${name}${timestamp} implements MigrationInterface {
  name = '${name}${timestamp}';

  async up(queryRunner: QueryRunner): Promise<void> {
${queryLines(up)}
  }

  async down(queryRunner: QueryRunner): Promise<void> {
${queryLines(down)}
  }
}
`;

/** AddStockSplit → add-stock-split (파일 이름) */
export const toKebabCase = (name: string): string =>
  name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase();
