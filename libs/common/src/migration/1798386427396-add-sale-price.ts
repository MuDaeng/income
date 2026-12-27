import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSalePrice1798386427396 implements MigrationInterface {
  name = 'AddSalePrice1798386427396';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `purchase_date_balance` ADD `salePrice` decimal(20,6) NULL");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` ADD `saleExchangeRate` decimal(20,6) NULL");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` ADD `saleKind` enum ('TRADE', 'TRANSFER_OUT') NOT NULL DEFAULT 'TRADE'");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `purchase_date_balance` DROP COLUMN `saleKind`");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` DROP COLUMN `saleExchangeRate`");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` DROP COLUMN `salePrice`");
  }
}
