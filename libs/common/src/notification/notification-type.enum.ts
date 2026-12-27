/** 알림 종류. 사용자는 종류마다 따로 동의한다 */
export enum NotificationType {
  /** 배당락일 직전 거래일 */
  EX_DIVIDEND = 'EX_DIVIDEND',
  /** 배당 지급 예정일 */
  DIVIDEND_PAID = 'DIVIDEND_PAID',
  /** 새로 공시된 배당이 줄어듦 */
  DIVIDEND_CUT = 'DIVIDEND_CUT',
  /** 배치 잡 실패 (관리자만) */
  BATCH_FAILED = 'BATCH_FAILED',
}

/** 관리자만 보고 동의할 수 있는 알림 */
export const ADMIN_NOTIFICATION_TYPES: readonly NotificationType[] = [
  NotificationType.BATCH_FAILED,
];
