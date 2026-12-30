import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {Security} from "../security/security.entity.js";
import {DividendType} from "../security/dividend-type.enum.js";

@Entity()
export class Dividend extends BaseTimeEntity {
    @PrimaryColumn()
    id: string;

    @PrimaryColumn({ type: 'date'})
    paymentDate: string;

    @PrimaryColumn({ type: 'enum', enum: DividendType })
    type: DividendType;

    /** 배당 기준일(record date). 기준일이 다른 배당을 한날 몰아서 지급하는 종목이 있어 PK에 넣는다 */
    @PrimaryColumn({ type: 'date'})
    noticeDate: string;

    /** 종목·지급일·종류·기준일이 모두 같은 배당의 순번 (1부터). 정기·특별(변동) 배당을 한날 나눠 공시하는 경우다 */
    @PrimaryColumn({ type: 'int', default: 1 })
    sequence: number;

    /**
     * 배당락일(ex-dividend date). 이 날 전날까지 매수하고, 이 날 이후(당일 포함) 매도해야 배당을 받는다.
     * 컬럼 추가 전에 저장한 행은 null (그때는 기준일 보유로 판정)
     */
    @Column({ type: 'date', nullable: true })
    exDividendDate: string | null;

    @Column(decimalColumn)
    amount: string;

    /**
     * 원천이 정기 지급이 아닌 배당(특별·추가 배당)으로 구분했는지. true면 예상 배당에서 반복하지 않는다.
     * Massive(USD)만 구분해 주고, KIS(KRW)는 구분이 없어 항상 false
     */
    @Column({ default: false })
    special: boolean;

    @ManyToOne(() => Security, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'id'})
    security: Security;
}