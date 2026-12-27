import { z } from 'zod';

export const capitalGainsSchema = z.object({
  /** 귀속 연도(결제일 기준). 생략하면 올해(Asia/Seoul) */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type CapitalGainsRequest = z.infer<typeof capitalGainsSchema>;
