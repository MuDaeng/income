import { z } from 'zod';
import { optionalAccountIdQuery } from './balance-fields.schema.js';

export const integratedBalanceSchema = z.object({
  /** 계좌 id (GET /accounts). 생략하면 전체 계좌 */
  accountId: optionalAccountIdQuery,
});

export type IntegratedBalanceRequest = z.infer<typeof integratedBalanceSchema>;
