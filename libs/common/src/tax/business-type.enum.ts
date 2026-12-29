/** 사업자 유형 (세금 적립 계산) */
export enum BusinessType {
    /** 3.3% (2027년 지급분부터 2.2%) 원천징수 프리랜서 (인적용역) */
    FREELANCER = 'FREELANCER',
    /** 세금계산서를 발행하는 일반과세자 */
    VAT_INVOICE = 'VAT_INVOICE',
}
