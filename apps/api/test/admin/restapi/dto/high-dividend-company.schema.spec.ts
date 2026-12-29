import {
  highDividendCompanyKeySchema,
  registerHighDividendCompanySchema,
} from '../../../../src/admin/restapi/dto/high-dividend-company.schema.js';

const BODY = { securityId: 'KR7005930003', year: 2026 };

describe('registerHighDividendCompanySchema', () => {
  it('memo는 생략할 수 있고 앞뒤 공백을 지운다', () => {
    expect(
      registerHighDividendCompanySchema.parse({ ...BODY, securityId: ' KR7005930003 ' }),
    ).toEqual(BODY);
    expect(registerHighDividendCompanySchema.parse({ ...BODY, memo: ' 공시 ' })).toEqual({
      ...BODY,
      memo: '공시',
    });
  });

  it.each([2026, 2029])('지급연도 %i년은 받는다', (year) => {
    expect(registerHighDividendCompanySchema.parse({ ...BODY, year }).year).toBe(year);
  });

  it.each([
    ['2025년', { year: 2025 }],
    ['2030년', { year: 2030 }],
    ['연도 문자열', { year: '2026' }],
    ['연도 생략', { year: undefined }],
    ['빈 종목', { securityId: ' ' }],
    ['메모 256자', { memo: 'a'.repeat(256) }],
  ])('%s은 거절한다', (_, override) => {
    expect(registerHighDividendCompanySchema.safeParse({ ...BODY, ...override }).success).toBe(false);
  });
});

describe('highDividendCompanyKeySchema', () => {
  it('쿼리 문자열 연도를 숫자로 바꾸고 범위를 검사한다', () => {
    expect(highDividendCompanyKeySchema.parse({ ...BODY, year: '2026' })).toEqual(BODY);
    expect(highDividendCompanyKeySchema.safeParse({ ...BODY, year: '2025' }).success).toBe(false);
    expect(highDividendCompanyKeySchema.safeParse({ securityId: BODY.securityId }).success).toBe(false);
  });
});
