import { describe, expect, it, vi } from 'vitest';
import { forEachChunk } from '../../src/base/in-chunks.js';

describe('forEachChunk', () => {
  it('size개씩 순서대로 나눠 차례로 호출하고, 비면 호출하지 않는다', async () => {
    const order: string[] = [];
    const write = vi.fn(async (chunk: number[]) => {
      order.push(`start ${chunk[0]}`);
      await Promise.resolve();
      order.push(`end ${chunk[0]}`);
    });

    await forEachChunk([1, 2, 3, 4, 5], 2, write);
    expect(write.mock.calls.map(([chunk]) => chunk)).toEqual([[1, 2], [3, 4], [5]]);
    expect(order).toEqual(['start 1', 'end 1', 'start 3', 'end 3', 'start 5', 'end 5']);

    write.mockClear();
    await forEachChunk([], 2, write);
    expect(write).not.toHaveBeenCalled();
  });
});
