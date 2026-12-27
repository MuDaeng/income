import { updateDividendGoalSchema } from '../../../../src/balance/restapi/dto/dividend-goal.schema.js';

const isValid = (body: unknown) => updateDividendGoalSchema.safeParse(body).success;

describe('updateDividendGoalSchema', () => {
  it.each(['1', '1000000', '999999999999', null])('%s 허용', (monthlyAmount) => {
    expect(isValid({ monthlyAmount })).toBe(true);
  });

  it.each(['0', '-1', '1.5', '01', '', 'abc', '1000000000000', 1000000, undefined])(
    '%s 거절',
    (monthlyAmount) => {
      expect(isValid({ monthlyAmount })).toBe(false);
    },
  );
});
