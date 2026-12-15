import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {MonthlyExpenseKind} from "./monthly-expense-kind.enum.js";
import {User} from "../user/user.entity.js";

/** 사용자가 귀속연도별로 입력한 월 지출 항목 (세금 적립 뒤 남는 돈 계산). 그 연도 목록은 PUT /tax-reserve가 통째로 교체한다 */
@Entity()
export class MonthlyExpenseItem extends BaseTimeEntity {
    @PrimaryColumn()
    userId: number;

    /** 귀속연도 */
    @PrimaryColumn()
    year: number;

    /** 그 연도 안의 순번이자 화면 순서 (요청 배열 순서, 1부터) */
    @PrimaryColumn()
    sequence: number;

    @Column({length: 50})
    name: string;

    @Column({type: 'enum', enum: MonthlyExpenseKind})
    kind: MonthlyExpenseKind;

    /** 월 금액 (원) */
    @Column(decimalColumn)
    monthlyAmount: string;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'userId'})
    user: User;
}
