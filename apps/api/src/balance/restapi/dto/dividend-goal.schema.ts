import { z } from 'zod';

/** PUT /dividend-goal 본문. 월 목표액은 1원 ~ 999,999,999,999원의 정수 문자열, null이면 목표 삭제 */
export const updateDividendGoalSchema = z.object({
  monthlyAmount: z
    .string()
    .regex(
      /^[1-9]\d{0,11}$/,
      '1원 이상 1조원 미만의 정수 문자열이어야 합니다. (예: "1000000")',
    )
    .nullable(),
});

export type UpdateDividendGoalRequest = z.infer<typeof updateDividendGoalSchema>;
