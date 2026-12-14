import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {BusinessType} from "./business-type.enum.js";
import {ExpenseMode} from "./expense-mode.enum.js";
import {User} from "../user/user.entity.js";

/**
 * 사용자별 세금 적립 설정 (한 사용자당 한 행, PK = User id).
 * 금액은 원 단위 정수로 저장한다. 직종(occupation)은 api의 직종 표(OCCUPATIONS) 키라서
 * 새 직종이 표 한 줄로 추가되도록 DB enum이 아닌 문자열로 둔다
 */
@Entity()
export class TaxReserveSetting extends BaseTimeEntity {
    @PrimaryColumn()
    id: number;

    @Column({type: 'enum', enum: BusinessType})
    businessType: BusinessType;

    /** 월 계약금 (공급가액, 원) */
    @Column(decimalColumn)
    monthlyAmount: string;

    /** 계약 시작 월 'YYYY-MM' */
    @Column({length: 7})
    contractStart: string;

    /** 계약 종료 월 'YYYY-MM'. null = 종료 미정 (연말까지) */
    @Column({type: 'varchar', length: 7, nullable: true})
    contractEnd: string | null;

    /** 직종 코드 (api tax-tables.ts OCCUPATIONS 키) */
    @Column({length: 30})
    occupation: string;

    /** 개업 연도 */
    @Column({type: 'int'})
    businessStartYear: number;

    /** 직전연도 수입금액. null = 모름 */
    @Column({...decimalColumn, nullable: true})
    previousYearRevenue: string | null;

    @Column({type: 'enum', enum: ExpenseMode})
    expenseMode: ExpenseMode;

    /** 연 실제 경비 (BOOK일 때 사용) */
    @Column({...decimalColumn, default: 0})
    bookExpenses: string;

    /** 기본공제 인원 (본인 포함) */
    @Column({type: 'int', default: 1})
    dependents: number;

    /** 노란우산공제 연 납입액 */
    @Column({...decimalColumn, default: 0})
    yellowUmbrella: string;

    /** 기타 소득공제 합계 */
    @Column({...decimalColumn, default: 0})
    otherDeductions: string;

    /** 청년창업중소기업 세액감면율 (0·50·75·100) */
    @Column({type: 'int', default: 0})
    startupReductionRate: number;

    /** 감면 시작 과세연도 (그 해부터 5년) */
    @Column({type: 'int', nullable: true})
    startupReductionStartYear: number | null;

    /** 연금저축 연 납입액 */
    @Column({...decimalColumn, default: 0})
    pensionSavings: string;

    /** IRP 연 납입액 */
    @Column({...decimalColumn, default: 0})
    irpContribution: string;

    /** 복식부기 기장세액공제 대상 여부 */
    @Column({default: false})
    doubleEntryBookkeeping: boolean;

    /** 전자신고세액공제 여부 */
    @Column({default: true})
    electronicFiling: boolean;

    /** 기타 세액공제 합계 */
    @Column({...decimalColumn, default: 0})
    otherTaxCredits: string;

    /** 전년도 종합소득세 결정세액 (중간예납 추정). null = 없음 */
    @Column({...decimalColumn, nullable: true})
    previousYearTax: string | null;

    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'id'})
    user: User;
}
