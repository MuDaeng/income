import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import { INSERT_CHUNK, insertInChunks } from '../../src/base/insert-in-chunks.js';

describe('insertInChunks', () => {
  it('INSERT_CHUNK개씩 나눠 insert하고, 비면 호출하지 않는다', async () => {
    const insert = vi.fn();
    const repository = { insert } as unknown as Repository<{ id: number }>;
    const rows = Array.from({ length: INSERT_CHUNK * 2 + 1 }, (_, id) => ({ id }));

    await insertInChunks(repository, rows);
    expect(insert.mock.calls.map(([chunk]) => (chunk as unknown[]).length)).toEqual([
      INSERT_CHUNK,
      INSERT_CHUNK,
      1,
    ]);

    insert.mockClear();
    await insertInChunks(repository, []);
    expect(insert).not.toHaveBeenCalled();
  });
});
