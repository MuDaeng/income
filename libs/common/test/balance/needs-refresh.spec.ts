import { needsRefresh } from '../../src/balance/needs-refresh.js';

describe('needsRefresh', () => {
  const TODAY = '2026-04-20';

  it('미매도 매수분이 있으면 true', () => {
    expect(needsRefresh([{ saleDate: '2020-01-02' }, { saleDate: null }], TODAY)).toBe(true);
  });

  it('전량 매도했어도 마지막 매도일이 1년 이내(경계일 포함)면 true', () => {
    expect(needsRefresh([{ saleDate: '2025-04-20' }], TODAY)).toBe(true);
    expect(needsRefresh([{ saleDate: '2026-04-01' }], TODAY)).toBe(true);
  });

  it('마지막 매도일이 1년보다 오래되면 false', () => {
    expect(needsRefresh([{ saleDate: '2025-04-19' }], TODAY)).toBe(false);
  });

  it('여러 매도분 중 가장 늦은 매도일 하나만 1년 이내여도 true', () => {
    expect(
      needsRefresh([{ saleDate: '2020-01-02' }, { saleDate: '2026-01-02' }, { saleDate: '2024-05-01' }], TODAY),
    ).toBe(true);
  });
});
