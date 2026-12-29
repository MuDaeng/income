import { HealthInsuranceType } from '@app/common';
import { calculateHealthInsuranceIncrease } from '../../src/tax/health-insurance-increase.js';

const { REGIONAL, EMPLOYEE } = HealthInsuranceType;

describe('calculateHealthInsuranceIncrease', () => {
  it('지역가입자: 사업소득금액에 금융소득 전액을 더한 보험료와의 1년 차이, 2026년 소득은 2027년 요율', () => {
    expect(calculateHealthInsuranceIncrease(2026, REGIONAL, '50000000', '40000000')).toEqual({
      type: REGIONAL,
      threshold: '10000000',
      exceedsThreshold: true,
      countedFinancialIncome: '40000000',
      // (9,000만 ÷ 12 × 7.19% = 539,250) − (5,000만 ÷ 12 × 7.19% = 299,583), × 12
      healthInsurance: '2876004',
      // (539,250 × 13.9% = 74,955) − (299,583 × 13.9% = 41,642), × 12
      longTermCare: '399756',
      totalAmount: '3275760',
      rateYear: 2027,
      healthRate: '0.0719',
      longTermCareRatio: '0.139',
      appliedFrom: '2027-11',
      appliedTo: '2028-10',
    });
  });

  it.each([REGIONAL, EMPLOYEE])('%s: 금융소득이 1,000만 원이면 0, 1원이라도 넘으면 전액 반영', (type) => {
    expect(calculateHealthInsuranceIncrease(2026, type, '50000000', '10000000')).toMatchObject({
      exceedsThreshold: false,
      countedFinancialIncome: '0',
      healthInsurance: '0',
      longTermCare: '0',
      totalAmount: '0',
    });
    const over = calculateHealthInsuranceIncrease(2026, type, '50000000', '10000001');
    expect(over).toMatchObject({ exceedsThreshold: true, countedFinancialIncome: '10000001' });
    expect(Number(over.healthInsurance)).toBeGreaterThan(700_000);
  });

  it('직장가입자: 사업소득금액과 금융소득 합계에서 2,000만 원을 뺀 금액에만 매긴다', () => {
    // 사업 500만 + 금융 1,500만 = 2,000만
    expect(calculateHealthInsuranceIncrease(2026, EMPLOYEE, '5000000', '15000000').totalAmount).toBe('0');
    // (500만 + 3,900만 − 2,000만) ÷ 12 × 7.19% = 143,800
    expect(calculateHealthInsuranceIncrease(2026, EMPLOYEE, '5000000', '39000000')).toMatchObject({
      healthInsurance: '1725600',
      // 143,800 × 13.9% = 19,988
      longTermCare: '239856',
    });
  });

  it('이미 상한이면 늘지 않고, 상한을 넘는 만큼은 잘린다', () => {
    expect(calculateHealthInsuranceIncrease(2026, REGIONAL, '900000000', '50000000').totalAmount).toBe('0');
    // 상한 4,715,790 − 7억 8,000만 ÷ 12 × 7.19% (4,673,500)
    expect(
      calculateHealthInsuranceIncrease(2026, REGIONAL, '780000000', '50000000').healthInsurance,
    ).toBe('507480');
  });

  it('지역가입자는 소득이 없어도 월 하한을 내므로 그만큼은 늘어난 금액이 아니다', () => {
    // 1,200만 ÷ 12 × 7.19% = 71,900 − 하한 20,160
    expect(
      calculateHealthInsuranceIncrease(2026, REGIONAL, '0', '12000000').healthInsurance,
    ).toBe('620880');
  });

  it('다음 해 요율이 없으면 가장 최근 연도 요율과 그 연도를 돌려준다', () => {
    expect(calculateHealthInsuranceIncrease(2027, REGIONAL, '50000000', '40000000')).toMatchObject({
      rateYear: 2027,
      appliedFrom: '2028-11',
      appliedTo: '2029-10',
    });
    expect(calculateHealthInsuranceIncrease(2025, REGIONAL, '50000000', '40000000')).toMatchObject({
      rateYear: 2026,
      longTermCareRatio: '0.1314',
    });
  });
});
