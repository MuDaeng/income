import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { User } from '../user/user.entity.js';
import { NotificationType } from './notification-type.enum.js';

/** 알림 종류별 수신 동의. 행이 없으면 동의하지 않은 것 */
@Entity()
export class NotificationConsent extends BaseTimeEntity {
  @PrimaryColumn()
  userId: number;

  @PrimaryColumn({ type: 'enum', enum: NotificationType })
  type: NotificationType;

  @Column()
  agreed: boolean;

  /** 마지막으로 동의한 시각. 철회해도 남는다 */
  @Column({ type: 'datetime' })
  agreedAt: Date;

  /** 철회한 시각. 동의 중이면 null */
  @Column({ type: 'datetime', nullable: true })
  withdrawnAt: Date | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;
}
