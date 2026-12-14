/** 월 지출 항목 종류. 국민연금은 소득공제, 건강보험은 장부(BOOK) 경비에 들어간다 */
export enum MonthlyExpenseKind {
    NATIONAL_PENSION = 'NATIONAL_PENSION',
    HEALTH_INSURANCE = 'HEALTH_INSURANCE',
    LIVING = 'LIVING',
    UTILITY = 'UTILITY',
    FIXED = 'FIXED',
    OTHER = 'OTHER',
}
