import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { Security } from './security.entity.js';

/**
 * 고배당기업(조세특례제한법 제104조의27) 지정. 관리자가 종목 + 배당 지급연도로 등록하며,
 * 그 해에 지급된 그 종목의 배당은 5월 신고 때 분리과세를 신청할 수 있는 배당으로 본다.
 * 요건 판정에 쓸 구분값을 주는 외부 API가 없어 KIND 공시를 보고 수동으로 지정한다
 */
@Entity()
export class HighDividendCompany extends BaseTimeEntity {
  /** 종목 id (ISIN, Security.id) */
  @PrimaryColumn()
  securityId: string;

  /** 배당 지급연도 (= 귀속연도) */
  @PrimaryColumn({ type: 'int' })
  year: number;

  /** 메모 (예: 2026-03-20 공시, 배당성향 42%) */
  @Column({ type: 'varchar', length: 255, nullable: true })
  memo: string | null;

  @ManyToOne(() => Security, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'securityId' })
  security: Security;
}
