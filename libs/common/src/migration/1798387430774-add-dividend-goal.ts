import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDividendGoal1798387430774 implements MigrationInterface {
  name = 'AddDividendGoal1798387430774';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE `dividend_goal` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `userId` int NOT NULL, `monthlyAmount` decimal(20,6) NOT NULL, PRIMARY KEY (`userId`)) ENGINE=InnoDB");
    await queryRunner.query("ALTER TABLE `dividend_goal` ADD CONSTRAINT `FK_e019e2e8ac44fc19cba78256894` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `dividend_goal` DROP FOREIGN KEY `FK_e019e2e8ac44fc19cba78256894`");
    await queryRunner.query("DROP TABLE `dividend_goal`");
  }
}
