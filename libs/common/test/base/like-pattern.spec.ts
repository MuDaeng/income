import { escapeLike } from '../../src/base/like-pattern.js';

describe('escapeLike', () => {
  it('\\, %, _ 앞에 \\를 붙인다', () => {
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
  });

  it('특수문자가 없으면 그대로 둔다', () => {
    expect(escapeLike('/admin/request-logs')).toBe('/admin/request-logs');
  });
});
