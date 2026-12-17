import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { BaseTimeEntity } from '../../src/base/base-time.entity.js';
import { runWithRequestIp } from '../../src/base/request-ip.context.js';
import { UPSERT_CHUNK, upsertInChunks } from '../../src/base/upsert-in-chunks.js';

type Row = BaseTimeEntity & { id: number };

describe('upsertInChunks', () => {
  it('이미 있는 행도 갱신되도록 updatedIp에 요청 IP를 넣고, createdIp는 넣지 않는다', async () => {
    const upsert = vi.fn();
    const repository = { upsert } as unknown as Repository<Row>;

    await runWithRequestIp('203.0.113.1', () => upsertInChunks(repository, [{ id: 1 }], ['id']));
    expect(upsert).toHaveBeenLastCalledWith([{ id: 1, updatedIp: '203.0.113.1' }], ['id']);

    await upsertInChunks(repository, [{ id: 1 }], ['id']);
    expect(upsert).toHaveBeenLastCalledWith([{ id: 1, updatedIp: null }], ['id']);
  });

  it('UPSERT_CHUNK개씩 나눠 같은 conflictPaths로 upsert하고, 비면 호출하지 않는다', async () => {
    const upsert = vi.fn();
    const repository = { upsert } as unknown as Repository<Row>;
    const rows = Array.from({ length: UPSERT_CHUNK * 2 + 1 }, (_, id) => ({ id }));

    await upsertInChunks(repository, rows, ['id']);
    expect(upsert.mock.calls.map(([chunk]) => (chunk as unknown[]).length)).toEqual([
      UPSERT_CHUNK,
      UPSERT_CHUNK,
      1,
    ]);
    expect(upsert.mock.calls.every(([, paths]) => (paths as string[])[0] === 'id')).toBe(true);

    upsert.mockClear();
    await upsertInChunks(repository, [], ['id']);
    expect(upsert).not.toHaveBeenCalled();
  });
});
