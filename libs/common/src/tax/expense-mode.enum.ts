/** 종합소득세 필요경비 계산 방식 */
export enum ExpenseMode {
    /** 직종(업종코드)의 단순·기준경비율 자동 판정 (추계) */
    RATE = 'RATE',
    /** 장부에 적은 실제 경비 */
    BOOK = 'BOOK',
}
