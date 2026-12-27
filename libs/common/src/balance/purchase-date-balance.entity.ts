import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import { BaseTimeEntity } from "../base/base-time.entity.js";
import { decimalColumn } from "../base/decimal-column.js";
import {UserBalance} from "./user-balance.entity.js";

@Entity()
export class PurchaseDateBalance extends BaseTimeEntity{
    @PrimaryColumn()
    userId: number;

    @PrimaryColumn({ default: 1 })
    accountId: number;

    @PrimaryColumn()
    securityId: string;

    /** 'YYYY-MM-DD' */
    @PrimaryColumn({ type: 'date' })
    purchaseDate: string;

    @PrimaryColumn()
    sequence: number;

    @Column(decimalColumn)
    amount: string;

    @Column(decimalColumn)
    price: string;

    /**
     * amount·price가 어느 날짜의 주식 수 기준인지 'YYYY-MM-DD'. null이면 purchaseDate.
     * 분할 뒤에 판 행만 매도일로 바뀐다(PurchaseWriter). 그 밖에는 분할이 있어도 amount·price를 고치지 않는다
     */
    @Column({ type: 'date', nullable: true })
    basisDate: string | null;

    /** 'YYYY-MM-DD', 매도 전이면 null */
    @Column({ type: 'date', nullable: true })
    saleDate: string | null;

    /** 구매 환율(1 USD당 원화, 소수 6자리 버림). KRW 종목이거나 환율을 모르면 null → 조회 시 매수일 환율로 대체 */
    @Column({ ...decimalColumn, nullable: true })
    exchangeRate: string | null;

    @ManyToOne(() => UserBalance, {onDelete: 'CASCADE'})
    @JoinColumn([
        {name: 'userId', referencedColumnName: 'userId'},
        {name: 'accountId', referencedColumnName: 'accountId'},
        {name: 'securityId', referencedColumnName: 'securityId'},
    ])
    userBalance: UserBalance;
}