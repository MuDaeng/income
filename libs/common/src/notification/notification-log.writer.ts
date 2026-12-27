import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, QueryFailedError, Repository } from 'typeorm';
import { NotificationLog } from './notification-log.entity.js';
import { NotificationType } from './notification-type.enum.js';

/** 발송 기록 선점과 오래된 기록 삭제 */
@Injectable()
export class NotificationLogWriter {
  constructor(
    @InjectRepository(NotificationLog)
    private readonly notificationLogRepository: Repository<NotificationLog>,
  ) {}

  /** 이 알림을 보낼 권리를 얻으면 true, 이미 누가 보냈거나 보내는 중이면 false. PK가 중복을 막아 동시에 불러도 하나만 true */
  async claim(
    userId: number,
    type: NotificationType,
    dedupeKey: string,
  ): Promise<boolean> {
    try {
      await this.notificationLogRepository.insert({
        userId,
        type,
        dedupeKey,
        sentAt: new Date(),
      });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) {
        return false;
      }
      throw error;
    }
  }

  /** sentAt이 before보다 이전인 행을 지운다 */
  async deleteBefore(before: Date): Promise<{ deleted: number }> {
    const { affected } = await this.notificationLogRepository.delete({
      sentAt: LessThan(before),
    });
    return { deleted: affected ?? 0 };
  }
}

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY';
