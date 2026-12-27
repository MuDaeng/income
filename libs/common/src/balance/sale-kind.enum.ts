/** 매도 행의 종류 */
export enum SaleKind {
    /** 매매로 판 행. 매매손익에 들어간다 */
    TRADE = 'TRADE',
    /** 타사 이체 등으로 나간 행. 매매가 아니므로 매매손익에서 뺀다 */
    TRANSFER_OUT = 'TRANSFER_OUT',
}
