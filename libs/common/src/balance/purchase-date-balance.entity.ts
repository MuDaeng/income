import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import { BaseTimeEntity } from "../base/base-time.entity.js";
import { decimalColumn } from "../base/decimal-column.js";
import {SaleKind} from "./sale-kind.enum.js";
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

    /** 매도가(종목 통화, 매도일의 주식 수 기준 1주당). 매도 전이거나 모르면 null → 조회 시 매도일 종가로 추정 */
    @Column({ ...decimalColumn, nullable: true })
    salePrice: string | null;

    /** 매도 환율(1 USD당 원화, 소수 6자리 버림). KRW 종목이거나 모르면 null → 조회 시 매도일 환율로 대체 */
    @Column({ ...decimalColumn, nullable: true })
    saleExchangeRate: string | null;

    /** 매도 행의 종류. 매도 전인 행에서는 의미가 없다 */
    @Column({ type: 'enum', enum: SaleKind, default: SaleKind.TRADE })
    saleKind: SaleKind;

    @ManyToOne(() => UserBalance, {onDelete: 'CASCADE'})
    @JoinColumn([
        {name: 'userId', referencedColumnName: 'userId'},
        {name: 'accountId', referencedColumnName: 'accountId'},
        {name: 'securityId', referencedColumnName: 'securityId'},
    ])
    userBalance: UserBalance;
}