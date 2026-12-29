import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {decimalColumn} from "../base/decimal-column.js";
import {BusinessType} from "./business-type.enum.js";
import {ExpenseMode} from "./expense-mode.enum.js";
import {HealthInsuranceType} from "./health-insurance-type.enum.js";
import {User} from "../user/user.entity.js";

/**
 * 사용자·귀속연도별 세금 적립 설정 (PK = User id + year). 계약(월 계약금·기간)은 TaxReserveContract.
 * 금액은 원 단위 정수로 저장한다. 직종(occupation)은 api의 직종 표(OCCUPATIONS) 키라서
 * 새 직종이 표 한 줄로 추가되도록 DB enum이 아닌 문자열로 둔다
 */
@Entity()
export class TaxReserveSetting extends BaseTimeEntity {
    @PrimaryColumn()
    id: number;

    /** 귀속연도 */
    @PrimaryColumn({type: 'int'})
    year: number;

    @Column({type: 'enum', enum: BusinessType})
    businessType: BusinessType;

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

    /** 고향사랑기부금 연 기부액 */
    @Column({...decimalColumn, default: 0})
    hometownDonation: string;

    /** true면 무기장가산세를 계산하지 않는다 (사용자가 소규모사업자 등으로 가산세가 없다고 판단할 때) */
    @Column({default: false})
    excludeNoBookkeepingPenalty: boolean;

    /**
     * 특수고용(노무제공자) 고용·산재보험 본인 부담분 반영 여부. true면 계약별 보험료를 월 입금액에서 빼고,
     * BOOK이면 필요경비에 넣는다
     */
    @Column({default: false})
    laborInsurance: boolean;

    /** 대금을 일한 다음 달에 받는지. true면 12월분은 다음 해 지급이라 다음 해 원천징수율로 뗀다 */
    @Column({default: false})
    paidNextMonth: boolean;

    /** 앱에 없는 이자·배당의 연 합계 (세전) */
    @Column({...decimalColumn, default: 0})
    otherFinancialIncome: string;

    /** 건강보험 가입 유형. null = 선택 안 함 (금융소득으로 늘어나는 보험료를 계산하지 않음) */
    @Column({type: 'enum', enum: HealthInsuranceType, nullable: true})
    healthInsuranceType: HealthInsuranceType | null;

    /** 전년도 종합소득세 결정세액 (중간예납 추정). null = 없음 */
    @Column({...decimalColumn, nullable: true})
    previousYearTax: string | null;

    /**
     * FK 이름을 직접 정한다. 기본 이름의 옛 FK가 PRIMARY(id)를 인덱스로 써서 PK에 year를 넣을 때
     * DROP PRIMARY KEY가 막히는데, 이름이 다르면 synchronize가 옛 FK를 먼저 지우고 PK를 바꾼 뒤 새로 만든다
     */
    @ManyToOne(() => User, {onDelete: 'CASCADE'})
    @JoinColumn({name: 'id', foreignKeyConstraintName: 'FK_tax_reserve_setting_user'})
    user: User;
}
