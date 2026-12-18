import { requestLogSchema } from '../../../../src/admin/restapi/dto/request-log.schema.js';

describe('requestLogSchema', () => {
  it('아무것도 없으면 limit 50', () => {
    expect(requestLogSchema.parse({})).toEqual({ limit: 50 });
  });

  it('쿼리 문자열을 숫자로 바꾸고 모든 필터를 받는다', () => {
    expect(
      requestLogSchema.parse({
        from: '2026-12-01',
        to: '2026-12-01',
        ip: ' 203.0.113.9 ',
        userId: '7',
        statusGroup: '4',
        path: '/balance',
        beforeId: '1000',
        limit: '200',
      }),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
      ip: '203.0.113.9',
      userId: 7,
      statusGroup: '4',
      path: '/balance',
      beforeId: 1000,
      limit: 200,
    });
  });

  it('limit 범위(1~200)·정수가 아니면 실패', () => {
    for (const limit of ['0', '201', '1.5', 'abc']) {
      expect(requestLogSchema.safeParse({ limit }).success).toBe(false);
    }
  });

  it('statusGroup은 2·3·4·5만', () => {
    for (const statusGroup of ['1', '6', '40', '']) {
      expect(requestLogSchema.safeParse({ statusGroup }).success).toBe(false);
    }
  });

  it('userId·beforeId는 양의 정수만, ip는 45자까지', () => {
    for (const query of [
      { userId: '0' },
      { userId: '-1' },
      { beforeId: '0' },
      { beforeId: '2.5' },
      { ip: '' },
      { ip: 'a'.repeat(46) },
    ]) {
      expect(requestLogSchema.safeParse(query).success).toBe(false);
    }
  });

  it('from이 to보다 늦으면 from에 오류', () => {
    const result = requestLogSchema.safeParse({ from: '2026-12-02', to: '2026-12-01' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['from'],
      message: '시작일은 종료일과 같거나 이전이어야 합니다.',
    });
  });

  it('날짜 형식이 틀리면 실패', () => {
    expect(requestLogSchema.safeParse({ from: '2026-13-01' }).success).toBe(false);
  });
});
