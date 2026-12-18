import { LessThan, type Repository } from 'typeorm';
import type { RequestLog } from '../../src/request-log/request-log.entity.js';
import { RequestLogWriter } from '../../src/request-log/request-log.writer.js';

describe('RequestLogWriter', () => {
  const insert = vi.fn();
  const remove = vi.fn();
  const writer = new RequestLogWriter({
    insert,
    delete: remove,
  } as unknown as Repository<RequestLog>);

  beforeEach(() => {
    insert.mockReset();
    remove.mockReset();
  });

  it('한 행을 insert한다', async () => {
    const row = {
      requestedAt: new Date('2026-12-19T01:00:00Z'),
      ip: '203.0.113.9',
      userId: 7,
      method: 'GET',
      url: '/balance',
      status: 200,
      durationMs: 12,
      userAgent: 'vitest',
    };
    insert.mockResolvedValue({});

    await writer.insert(row);

    expect(insert).toHaveBeenCalledWith(row);
  });

  it('기준 시각보다 이전에 도착한 행만 지우고 지운 수를 돌려준다', async () => {
    const before = new Date('2026-09-19T15:00:00Z');
    remove.mockResolvedValue({ affected: 3 });

    await expect(writer.deleteBefore(before)).resolves.toEqual({ deleted: 3 });
    expect(remove).toHaveBeenCalledWith({ requestedAt: LessThan(before) });
  });

  it('affected가 없으면 0', async () => {
    remove.mockResolvedValue({});

    await expect(writer.deleteBefore(new Date())).resolves.toEqual({ deleted: 0 });
  });
});
