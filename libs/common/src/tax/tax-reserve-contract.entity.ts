import {Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {User} from "../user/user.entity.js";

/** 세금 적립 계약 하나: start~end 동안 매달 같은 계약금. 목록은 PUT /tax-reserve가 통째로 교체한다 */
@Entity()
export class TaxReserveContract extends BaseTimeEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    userId: number;

    /** 계약 시작 월 'YYYY-MM' */
    @Column({length: 7})
    start: string;

    /** 계약 종료 월 'YYYY-MM'. null = 종료 미정 (연말까지) */
    @Column({type: 'varchar', length: 7, nullable: true})
    end: string | null;

    /** 월 계약금 (공급가액, 원) */
    @Column(decimalColumn)
    monthlyAmount: string;

    /** 입력 순서 (요청 배열 순서, 0부터) */
    @Column({type: 'int'})
    sortOrder: number;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'userId'})
    user: User;
}
