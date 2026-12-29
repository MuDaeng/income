import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMarketHoliday1798551395820 implements MigrationInterface {
  name = 'AddMarketHoliday1798551395820';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE `market_holiday` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `market` enum ('KR', 'US') NOT NULL, `date` date NOT NULL, PRIMARY KEY (`market`, `date`)) ENGINE=InnoDB");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE `market_holiday`");
  }
}
