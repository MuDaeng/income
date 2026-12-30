import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 한날 지급되는 배당을 따로 저장하도록 PK를 (id, paymentDate)에서 넓힌다. 외래 키(id → security)가 PK를 인덱스로 쓰므로
 * 한 문장으로 바꾼다. 이미 덮어쓴 배당은 배포 뒤 --run=us-dividends-backfill로 다시 받는다.
 * down은 한날 지급되는 배당이 저장된 뒤에는 중복 키로 실패한다
 */
export class DividendSameDayKey1798590056154 implements MigrationInterface {
  name = 'DividendSameDayKey1798590056154';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `dividend` ADD `sequence` int NOT NULL DEFAULT '1', DROP PRIMARY KEY, ADD PRIMARY KEY (`id`, `paymentDate`, `type`, `noticeDate`, `sequence`)");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `dividend` DROP PRIMARY KEY, ADD PRIMARY KEY (`id`, `paymentDate`), DROP COLUMN `sequence`");
  }
}
