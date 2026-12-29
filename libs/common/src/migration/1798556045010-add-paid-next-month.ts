import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaidNextMonth1798556045010 implements MigrationInterface {
  name = 'AddPaidNextMonth1798556045010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` ADD `paidNextMonth` tinyint NOT NULL DEFAULT 0");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` DROP COLUMN `paidNextMonth`");
  }
}
