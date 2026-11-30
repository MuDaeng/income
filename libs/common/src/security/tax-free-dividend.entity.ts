import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { Security } from './security.entity.js';

/**
 * 비과세 배당(자본준비금 감액배당) 지정. 관리자가 종목 + 배당 기준일(record date) 기간으로 등록하며,
 * 기준일이 그 기간인 그 종목의 배당은 일반 계좌에서도 세금 0으로 계산한다.
 * 외부 API(KIS·data.go.kr·DART) 어디에도 감액배당 구분값이 없어 수동으로 지정한다
 */
@Entity()
export class TaxFreeDividend extends BaseTimeEntity {
  /** 종목 id (ISIN, Security.id) */
  @PrimaryColumn()
  id: string;

  /** 비과세 시작 배당 기준일 (포함) */
  @PrimaryColumn({ type: 'date' })
  fromDate: string;

  /** 비과세 마지막 배당 기준일 (포함). null이면 끝 없음 */
  @Column({ type: 'date', nullable: true })
  toDate: string | null;

  /** 메모 (예: 자본준비금 감액배당 2026~2030) */
  @Column({ type: 'varchar', length: 255, nullable: true })
  memo: string | null;

  @ManyToOne(() => Security, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'id' })
  security: Security;
}
