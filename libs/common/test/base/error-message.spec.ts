import { describe, expect, it } from 'vitest';
import { errorMessage } from '../../src/base/error-message.js';

describe('errorMessage', () => {
  it('Error면 message', () => {
    expect(errorMessage(new Error('실패'))).toBe('실패');
  });

  it('Error가 아니면 문자열로 바꾼다', () => {
    expect(errorMessage('문자열')).toBe('문자열');
    expect(errorMessage(42)).toBe('42');
    expect(errorMessage(null)).toBe('null');
  });
});
