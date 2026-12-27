import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { PUSH_ENDPOINT_MAX_LENGTH } from '../client/web-push/push-endpoint.js';
import { User } from '../user/user.entity.js';

/**
 * 브라우저(기기)별 웹 푸시 구독. endpoint·p256dh·auth를 알면 그 기기로 알림을 보낼 수 있으므로 응답·로그에 남기지 않는다.
 * 구독 하나의 주인은 한 명뿐이다 (공용 PC에서 사용자가 바뀌면 이전 사용자의 행을 지운다)
 */
@Entity()
export class PushSubscription extends BaseTimeEntity {
  @PrimaryColumn()
  userId: number;

  /** endpoint의 sha256 (hex). endpoint가 길어 키로 쓸 수 없다 */
  @PrimaryColumn({ type: 'char', length: 64 })
  @Index({ unique: true })
  endpointHash: string;

  @Column({ type: 'varchar', length: PUSH_ENDPOINT_MAX_LENGTH })
  endpoint: string;

  @Column({ type: 'varchar', length: 100 })
  p256dh: string;

  @Column({ type: 'varchar', length: 50 })
  auth: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;
}
