import { capitalGainsSchema } from '../../../../src/balance/restapi/dto/capital-gains.schema.js';

describe('capitalGainsSchema', () => {
  it('year는 생략할 수 있고 숫자로 바꾼다', () => {
    expect(capitalGainsSchema.parse({})).toEqual({});
    expect(capitalGainsSchema.parse({ year: '2026' })).toEqual({ year: 2026 });
  });

  it.each(['', 'abc', '2026.5', '1999', '2101'])('year가 "%s"이면 거절한다', (year) => {
    expect(capitalGainsSchema.safeParse({ year }).success).toBe(false);
  });
});
