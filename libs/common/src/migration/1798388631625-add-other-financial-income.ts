import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOtherFinancialIncome1798388631625 implements MigrationInterface {
  name = 'AddOtherFinancialIncome1798388631625';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` ADD `otherFinancialIncome` decimal(20,6) NOT NULL DEFAULT '0.000000'");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` DROP COLUMN `otherFinancialIncome`");
  }
}
