import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDividendSpecial1798387430773 implements MigrationInterface {
  name = 'AddDividendSpecial1798387430773';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `dividend` ADD `special` tinyint NOT NULL DEFAULT 0");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `dividend` DROP COLUMN `special`");
  }
}
