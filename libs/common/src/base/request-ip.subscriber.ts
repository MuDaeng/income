import {
  type EntitySubscriberInterface,
  EventSubscriber,
  type InsertEvent,
  type UpdateEvent,
} from 'typeorm';
import { BaseTimeEntity } from './base-time.entity.js';
import { currentRequestIp } from './request-ip.context.js';

/**
 * BaseTimeEntity의 createdIp·updatedIp를 현재 요청 IP로 채운다 (save, insert, update).
 * upsert로 이미 있는 행을 고칠 때는 덮어쓸 컬럼이 여기보다 먼저 정해지므로 upsertInChunks가 updatedIp를 직접 넣는다
 */
@EventSubscriber()
export class RequestIpSubscriber
  implements EntitySubscriberInterface<BaseTimeEntity>
{
  listenTo() {
    return BaseTimeEntity;
  }

  beforeInsert({ entity }: InsertEvent<BaseTimeEntity>): void {
    const ip = currentRequestIp();
    entity.createdIp = ip;
    entity.updatedIp = ip;
  }

  beforeUpdate({ entity }: UpdateEvent<BaseTimeEntity>): void {
    if (entity) {
      entity.updatedIp = currentRequestIp();
    }
  }
}
