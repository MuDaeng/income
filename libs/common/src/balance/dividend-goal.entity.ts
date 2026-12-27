import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {User} from "../user/user.entity.js";

/** 사용자의 월 배당 목표 (세후). 목표가 없으면 행이 없다 */
@Entity()
export class DividendGoal extends BaseTimeEntity {
    @PrimaryColumn()
    userId: number;

    /** 월 목표액 (원 단위 정수) */
    @Column(decimalColumn)
    monthlyAmount: string;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'userId'})
    user: User;
}
