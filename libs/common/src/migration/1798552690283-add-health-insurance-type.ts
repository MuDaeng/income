import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHealthInsuranceType1798552690283 implements MigrationInterface {
  name = 'AddHealthInsuranceType1798552690283';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` ADD `healthInsuranceType` enum ('REGIONAL', 'EMPLOYEE') NULL");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `tax_reserve_setting` DROP COLUMN `healthInsuranceType`");
  }
}
