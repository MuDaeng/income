import { ApiProperty } from '@nestjs/swagger';
import { NotificationType } from '@app/common';

export class NotificationConsentDto {
  @ApiProperty({
    enum: NotificationType,
    description:
      '알림 종류. EX_DIVIDEND: 배당락일 직전 거래일, DIVIDEND_PAID: 배당 지급 예정일, DIVIDEND_CUT: 배당 감소 공시, BATCH_FAILED: 배치 실패(관리자만)',
  })
  type: NotificationType;

  @ApiProperty({ description: '동의했는지' })
  agreed: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: '동의한 시각 (동의하지 않았거나 철회했으면 null)',
  })
  agreedAt: Date | null;
}

export class NotificationSettingsResponse {
  @ApiProperty({
    description:
      '서버가 알림을 보낼 수 있는지. false면 구독 등록과 시험 알림이 409',
  })
  enabled: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'pushManager.subscribe()의 applicationServerKey (VAPID 공개 키, base64url). enabled가 false면 null',
  })
  publicKey: string | null;

  @ApiProperty({
    type: [NotificationConsentDto],
    description: '알림 종류별 동의 상태 (BATCH_FAILED는 관리자에게만)',
  })
  types: NotificationConsentDto[];
}

export class NotificationTestResponse {
  @ApiProperty({ description: '푸시 서비스가 받은 기기 수' })
  sent: number;

  @ApiProperty({ description: '구독이 없어져 지운 기기 수' })
  expired: number;

  @ApiProperty({ description: '보내지 못한 기기 수' })
  failed: number;
}
