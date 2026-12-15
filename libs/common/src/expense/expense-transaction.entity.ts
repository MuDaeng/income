import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {MonthlyExpenseKind} from "../tax/monthly-expense-kind.enum.js";
import {User} from "../user/user.entity.js";
import {ExpenseSource} from "./expense-source.enum.js";

/**
 * 가계부 지출 거래 한 건 (뱅크샐러드 엑셀의 타입 "지출"). 거래 고유 ID가 없어서
 * POST /expense-transactions/import가 사용자의 기간 거래를 지우고 다시 넣는다
 */
@Entity()
export class ExpenseTransaction extends BaseTimeEntity {
    @PrimaryColumn()
    userId: number;

    /** 거래 일시. KST 벽시계 시각이 DATETIME에 그대로 들어간다 (DatabaseModule timezone +09:00) */
    @PrimaryColumn({type: 'datetime'})
    occurredAt: Date;

    /** 같은 일시 안의 순번 (등록 요청 배열 순서, 1부터) */
    @PrimaryColumn()
    sequence: number;

    /** 대분류 (예: 주거/통신) */
    @Column({length: 50})
    category: string;

    /** 소분류 (예: 월세). null = 없음 */
    @Column({type: 'varchar', length: 50, nullable: true})
    subcategory: string | null;

    /** 내용 (가맹점·적요) */
    @Column({length: 200})
    content: string;

    /** 금액 (원 정수). 지출 양수, 환불 음수 */
    @Column(decimalColumn)
    amount: string;

    /** 결제수단 */
    @Column({length: 100})
    paymentMethod: string;

    @Column({type: 'enum', enum: MonthlyExpenseKind})
    kind: MonthlyExpenseKind;

    @Column({type: 'enum', enum: ExpenseSource, default: ExpenseSource.BANKSALAD})
    source: ExpenseSource;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'userId'})
    user: User;
}
