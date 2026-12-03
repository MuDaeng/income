import { periodReturnSchema } from '../../../../src/balance/restapi/dto/period-return.schema.js';

describe('periodReturnSchema', () => {
  it('시작일 <= 종료일이면 통과한다', () => {
    expect(
      periodReturnSchema.safeParse({ from: '2026-01-01', to: '2026-01-01' }).success,
    ).toBe(true);
  });

  it('accountId는 선택이고, 양의 정수가 아니면 accountId 오류', () => {
    const range = { from: '2026-01-01', to: '2026-01-31' };
    expect(periodReturnSchema.safeParse({ ...range, accountId: '2' }).success).toBe(true);

    const result = periodReturnSchema.safeParse({ ...range, accountId: '0' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['accountId']);
  });

  it('reinvested는 선택 boolean 문자열이고, 그 밖의 값은 reinvested 오류', () => {
    expect(periodReturnSchema.parse({ reinvested: 'true' }).reinvested).toBe(true);
    expect(periodReturnSchema.parse({ reinvested: 'false' }).reinvested).toBe(false);
    expect(periodReturnSchema.parse({}).reinvested).toBeUndefined();

    const result = periodReturnSchema.safeParse({ reinvested: 'maybe' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['reinvested']);
  });

  it('시작일·종료일은 둘 다 선택이다 (from 생략 = 처음부터, to 생략 = 오늘)', () => {
    expect(periodReturnSchema.safeParse({}).success).toBe(true);
    expect(periodReturnSchema.safeParse({ from: '2026-01-01' }).success).toBe(true);
    expect(periodReturnSchema.safeParse({ to: '2026-01-31' }).success).toBe(true);
  });

  it('날짜 형식이 틀리면 거절한다', () => {
    expect(
      periodReturnSchema.safeParse({ from: '20260101', to: '2026-01-31' }).success,
    ).toBe(false);
    expect(periodReturnSchema.safeParse({ to: '2026-13-01' }).success).toBe(false);
  });

  it('시작일이 종료일보다 뒤면 from에 오류를 낸다', () => {
    const result = periodReturnSchema.safeParse({ from: '2026-02-01', to: '2026-01-01' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['from']);
  });
});
