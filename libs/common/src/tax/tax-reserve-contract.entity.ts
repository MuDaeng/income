import {Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {User} from "../user/user.entity.js";

/** 세금 적립 계약 하나: start~end 동안 매달 같은 계약금. 그 연도 목록은 PUT /tax-reserve가 통째로 교체한다 */
@Entity()
export class TaxReserveContract extends BaseTimeEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    userId: number;

    /**
     * 귀속연도. null은 연도별 저장 전에 있던 행뿐이고, api 기동 때 TaxReserveContractWriter가 start의 연도로 채운다.
     * 기존 행마다 연도가 달라 컬럼 기본값으로는 채울 수 없어서 nullable로 둔다
     */
    @Column({type: 'int', nullable: true})
    year: number | null;

    /** 계약 시작 월 'YYYY-MM' */
    @Column({length: 7})
    start: string;

    /** 계약 종료 월 'YYYY-MM'. null = 종료 미정 (그해 12월까지) */
    @Column({type: 'varchar', length: 7, nullable: true})
    end: string | null;

    /** 월 계약금 (공급가액, 원) */
    @Column(decimalColumn)
    monthlyAmount: string;

    /** 노무제공자 본인 부담 고용보험료 (월, 원). 설정 laborInsurance가 켜졌을 때만 계산에 쓴다 */
    @Column({...decimalColumn, default: 0})
    employmentInsurance: string;

    /** 노무제공자 본인 부담 산재보험료 (월, 원). 설정 laborInsurance가 켜졌을 때만 계산에 쓴다 */
    @Column({...decimalColumn, default: 0})
    industrialAccidentInsurance: string;

    /** 입력 순서 (요청 배열 순서, 0부터) */
    @Column({type: 'int'})
    sortOrder: number;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'userId'})
    user: User;
}
