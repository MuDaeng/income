import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStockSplit1798385186542 implements MigrationInterface {
  name = 'AddStockSplit1798385186542';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE `stock_split` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `id` varchar(255) NOT NULL, `effectiveDate` date NOT NULL, `ratioFrom` decimal(20,6) NOT NULL, `ratioTo` decimal(20,6) NOT NULL, `source` enum ('KIS', 'MASSIVE', 'MANUAL') NOT NULL, PRIMARY KEY (`id`, `effectiveDate`)) ENGINE=InnoDB");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` ADD `basisDate` date NULL");
    await queryRunner.query("ALTER TABLE `security_search` CHANGE `type` `type` enum ('income', 'price', 'split') NOT NULL DEFAULT 'income'");
    await queryRunner.query("ALTER TABLE `stock_split` ADD CONSTRAINT `FK_ffbc97e51636fbc821031d8f6e2` FOREIGN KEY (`id`) REFERENCES `security`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `stock_split` DROP FOREIGN KEY `FK_ffbc97e51636fbc821031d8f6e2`");
    await queryRunner.query("ALTER TABLE `security_search` CHANGE `type` `type` enum ('income', 'price') NOT NULL DEFAULT 'income'");
    await queryRunner.query("ALTER TABLE `purchase_date_balance` DROP COLUMN `basisDate`");
    await queryRunner.query("DROP TABLE `stock_split`");
  }
}
