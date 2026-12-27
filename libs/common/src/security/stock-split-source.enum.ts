/** 분할 정보의 출처 */
export enum StockSplitSource {
  /** 국내: KIS 예탁원정보(액면교체) */
  KIS = 'KIS',
  /** 미국: Massive Splits */
  MASSIVE = 'MASSIVE',
  /** 관리자가 직접 등록. 자동 수집이 덮어쓰지 않는다 */
  MANUAL = 'MANUAL',
}
