import { describe, expect, it } from 'vitest';
import type { InsertEvent, UpdateEvent } from 'typeorm';
import type { BaseTimeEntity } from '../../src/base/base-time.entity.js';
import { currentRequestIp, runWithRequestIp } from '../../src/base/request-ip.context.js';
import { RequestIpSubscriber } from '../../src/base/request-ip.subscriber.js';

describe('RequestIpSubscriber', () => {
  const subscriber = new RequestIpSubscriber();
  const insert = (entity: object) =>
    subscriber.beforeInsert({ entity } as InsertEvent<BaseTimeEntity>);
  const update = (entity?: object) =>
    subscriber.beforeUpdate({ entity } as UpdateEvent<BaseTimeEntity>);

  it('생성하면 createdIp·updatedIp, 수정하면 updatedIp만 요청 IP로 채운다', () => {
    const row = {};
    runWithRequestIp('203.0.113.1', () => insert(row));
    expect(row).toEqual({ createdIp: '203.0.113.1', updatedIp: '203.0.113.1' });

    runWithRequestIp('203.0.113.2', () => update(row));
    expect(row).toEqual({ createdIp: '203.0.113.1', updatedIp: '203.0.113.2' });
  });

  it('요청 밖(배치)에서는 null로 둔다', () => {
    const row = { createdIp: '203.0.113.1', updatedIp: '203.0.113.1' };
    update(row);
    expect(row).toEqual({ createdIp: '203.0.113.1', updatedIp: null });
    expect(() => update(undefined)).not.toThrow();
  });

  it('동시에 처리하는 요청끼리 IP가 섞이지 않는다', async () => {
    const read = (ip: string, ms: number) =>
      runWithRequestIp(ip, async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return currentRequestIp();
      });
    expect(await Promise.all([read('203.0.113.1', 10), read('203.0.113.2', 1)])).toEqual([
      '203.0.113.1',
      '203.0.113.2',
    ]);
  });
});
