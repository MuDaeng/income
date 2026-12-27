import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { decimalColumn } from '../base/decimal-column.js';
import { Security } from './security.entity.js';
import { StockSplitSource } from './stock-split-source.enum.js';

/**
 * 주식 분할·병합. 옛 ratioFrom주가 새 ratioTo주가 된다 (10:1 분할은 1 → 10, 1:10 병합은 10 → 1).
 * 매수분의 저장 수량·단가는 분할 때 고치지 않고, 조회할 때 이 비율로 환산한다
 */
@Entity()
export class StockSplit extends BaseTimeEntity {
  /** 종목 id (ISIN, Security.id) */
  @PrimaryColumn()
  id: string;

  /** 새 주식 수·가격으로 거래를 시작하는 날 'YYYY-MM-DD' (미국은 미국 날짜). 당일은 분할 후 기준 */
  @PrimaryColumn({ type: 'date' })
  effectiveDate: string;

  @Column(decimalColumn)
  ratioFrom: string;

  @Column(decimalColumn)
  ratioTo: string;

  @Column({ type: 'enum', enum: StockSplitSource })
  source: StockSplitSource;

  @ManyToOne(() => Security, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'id' })
  security: Security;
}
