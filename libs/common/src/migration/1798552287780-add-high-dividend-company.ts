import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHighDividendCompany1798552287780 implements MigrationInterface {
  name = 'AddHighDividendCompany1798552287780';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE `high_dividend_company` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `securityId` varchar(255) NOT NULL, `year` int NOT NULL, `memo` varchar(255) NULL, PRIMARY KEY (`securityId`, `year`)) ENGINE=InnoDB");
    await queryRunner.query("ALTER TABLE `high_dividend_company` ADD CONSTRAINT `FK_f724994d635741fbe5c4b012084` FOREIGN KEY (`securityId`) REFERENCES `security`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `high_dividend_company` DROP FOREIGN KEY `FK_f724994d635741fbe5c4b012084`");
    await queryRunner.query("DROP TABLE `high_dividend_company`");
  }
}
