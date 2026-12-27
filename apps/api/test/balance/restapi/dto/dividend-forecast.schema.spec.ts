import { dividendForecastSchema } from '../../../../src/balance/restapi/dto/dividend-forecast.schema.js';

describe('dividendForecastSchema', () => {
  it.each([
    ['생략 (전체 계좌)', {}],
    ['계좌 id', { accountId: '2' }],
  ])('%s이면 통과한다', (_, input) => {
    expect(dividendForecastSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    ['0', { accountId: '0' }],
    ['숫자가 아닌 값', { accountId: 'abc' }],
  ])('%s이면 accountId 오류', (_, input) => {
    const result = dividendForecastSchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ['accountId'],
    ]);
  });
});
