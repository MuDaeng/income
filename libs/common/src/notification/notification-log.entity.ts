import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../user/user.entity.js';
import { NotificationType } from './notification-type.enum.js';

/** 보낸 알림. 보내기 전에 행을 먼저 넣어(선점) 같은 알림을 두 번 보내지 않는다. 90일 뒤 배치가 지운다 */
@Entity()
export class NotificationLog {
  @PrimaryColumn()
  userId: number;

  @PrimaryColumn({ type: 'enum', enum: NotificationType })
  type: NotificationType;

  /** 같은 알림인지 가르는 값: 배당 알림은 날짜, 배치 실패는 '잡 이름:날짜' (한국 날짜) */
  @PrimaryColumn({ type: 'varchar', length: 100 })
  dedupeKey: string;

  /** 선점한 시각 (발송 직전) */
  @Column({ type: 'datetime' })
  sentAt: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;
}
