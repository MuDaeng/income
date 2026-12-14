import { describe, expect, it } from 'vitest';
import { groupBy } from '../../src/base/collection.js';

describe('groupBy', () => {
  it('키가 처음 나온 순서로 묶고, 묶음 안은 원래 순서를 지킨다', () => {
    const rows = [
      { key: 'b', n: 1 },
      { key: 'a', n: 2 },
      { key: 'b', n: 3 },
    ];

    const groups = groupBy(rows, (row) => row.key);

    expect([...groups.keys()]).toEqual(['b', 'a']);
    expect(groups.get('b')?.map((row) => row.n)).toEqual([1, 3]);
    expect(groups.get('a')?.map((row) => row.n)).toEqual([2]);
  });

  it('비어 있으면 빈 Map을 돌려준다', () => {
    expect(groupBy([], String).size).toBe(0);
  });
});
