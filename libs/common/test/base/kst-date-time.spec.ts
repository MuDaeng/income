import { describe, expect, it } from 'vitest';
import { formatKstDateTime, parseKstDateTime } from '../../src/base/kst-date-time.js';

describe('kst-date-time', () => {
  it('KST 벽시계 일시를 그 순간의 Date로 바꾼다', () => {
    expect(parseKstDateTime('2025-01-01T08:30:00')).toEqual(new Date('2024-12-31T23:30:00Z'));
  });

  it('Date를 KST 벽시계 일시로 되돌린다 (날짜가 넘어가는 시각 포함)', () => {
    expect(formatKstDateTime(new Date('2024-12-31T23:30:00Z'))).toBe('2025-01-01T08:30:00');
    expect(formatKstDateTime(parseKstDateTime('2025-12-31T23:59:59'))).toBe('2025-12-31T23:59:59');
  });
});
