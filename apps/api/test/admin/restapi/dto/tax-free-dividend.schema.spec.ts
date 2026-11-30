import {
  registerTaxFreeDividendSchema,
  taxFreeDividendKeySchema,
} from '../../../../src/admin/restapi/dto/tax-free-dividend.schema.js';

describe('registerTaxFreeDividendSchema', () => {
  it('to·memo는 생략할 수 있고 securityId·memo의 앞뒤 공백을 지운다', () => {
    expect(
      registerTaxFreeDividendSchema.parse({
        securityId: ' KR7316140003 ',
        from: '2026-01-01',
      }),
    ).toEqual({ securityId: 'KR7316140003', from: '2026-01-01' });
    expect(
      registerTaxFreeDividendSchema.parse({
        securityId: 'KR7316140003',
        from: '2026-01-01',
        to: '2030-12-31',
        memo: ' 자본준비금 감액배당 ',
      }),
    ).toEqual({
      securityId: 'KR7316140003',
      from: '2026-01-01',
      to: '2030-12-31',
      memo: '자본준비금 감액배당',
    });
  });

  it('from이 to보다 뒤면 from 필드 오류', () => {
    const result = registerTaxFreeDividendSchema.safeParse({
      securityId: 'KR7316140003',
      from: '2026-02-01',
      to: '2026-01-31',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['from']);
  });

  it('날짜 형식이 틀리거나 필수값이 없거나 메모가 255자를 넘으면 실패', () => {
    for (const body of [
      { securityId: 'KR7316140003', from: '2026-1-1' },
      { securityId: 'KR7316140003', from: '2026-01-01', to: '2026-13-01' },
      { securityId: '', from: '2026-01-01' },
      { securityId: 'KR7316140003' },
      { securityId: 'KR7316140003', from: '2026-01-01', memo: 'a'.repeat(256) },
    ]) {
      expect(registerTaxFreeDividendSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe('taxFreeDividendKeySchema', () => {
  it('securityId와 from이 모두 필요하다', () => {
    expect(
      taxFreeDividendKeySchema.parse({ securityId: 'KR7316140003', from: '2026-01-01' }),
    ).toEqual({ securityId: 'KR7316140003', from: '2026-01-01' });
    expect(taxFreeDividendKeySchema.safeParse({ securityId: 'KR7316140003' }).success).toBe(false);
    expect(taxFreeDividendKeySchema.safeParse({ from: '2026-01-01' }).success).toBe(false);
  });
});
