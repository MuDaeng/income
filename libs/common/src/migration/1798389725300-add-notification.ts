import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNotification1798389725300 implements MigrationInterface {
  name = 'AddNotification1798389725300';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE `notification_consent` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `userId` int NOT NULL, `type` enum ('EX_DIVIDEND', 'DIVIDEND_PAID', 'DIVIDEND_CUT', 'BATCH_FAILED') NOT NULL, `agreed` tinyint NOT NULL, `agreedAt` datetime NOT NULL, `withdrawnAt` datetime NULL, PRIMARY KEY (`userId`, `type`)) ENGINE=InnoDB");
    await queryRunner.query("CREATE TABLE `notification_log` (`userId` int NOT NULL, `type` enum ('EX_DIVIDEND', 'DIVIDEND_PAID', 'DIVIDEND_CUT', 'BATCH_FAILED') NOT NULL, `dedupeKey` varchar(100) NOT NULL, `sentAt` datetime NOT NULL, PRIMARY KEY (`userId`, `type`, `dedupeKey`)) ENGINE=InnoDB");
    await queryRunner.query("CREATE TABLE `push_subscription` (`createdAt` timestamp(6) NOT NULL COMMENT '생성일' DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` timestamp(6) NOT NULL COMMENT '수정일' DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `createdIp` varchar(45) NULL COMMENT '생성 요청 IP', `updatedIp` varchar(45) NULL COMMENT '수정 요청 IP', `userId` int NOT NULL, `endpointHash` char(64) NOT NULL, `endpoint` varchar(2048) NOT NULL, `p256dh` varchar(100) NOT NULL, `auth` varchar(50) NOT NULL, UNIQUE INDEX `IDX_dc278ddd6b93a8a4bf7bbbc6f1` (`endpointHash`), PRIMARY KEY (`userId`, `endpointHash`)) ENGINE=InnoDB");
    await queryRunner.query("ALTER TABLE `notification_consent` ADD CONSTRAINT `FK_bb0cc449ff16dd6d07992dae26c` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
    await queryRunner.query("ALTER TABLE `notification_log` ADD CONSTRAINT `FK_2f40110b0e8bd7f9e6ec23c930d` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
    await queryRunner.query("ALTER TABLE `push_subscription` ADD CONSTRAINT `FK_8a227cbc3dc43c0d56117ea1563` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `push_subscription` DROP FOREIGN KEY `FK_8a227cbc3dc43c0d56117ea1563`");
    await queryRunner.query("ALTER TABLE `notification_log` DROP FOREIGN KEY `FK_2f40110b0e8bd7f9e6ec23c930d`");
    await queryRunner.query("ALTER TABLE `notification_consent` DROP FOREIGN KEY `FK_bb0cc449ff16dd6d07992dae26c`");
    await queryRunner.query("DROP INDEX `IDX_dc278ddd6b93a8a4bf7bbbc6f1` ON `push_subscription`");
    await queryRunner.query("DROP TABLE `push_subscription`");
    await queryRunner.query("DROP TABLE `notification_log`");
    await queryRunner.query("DROP TABLE `notification_consent`");
  }
}
