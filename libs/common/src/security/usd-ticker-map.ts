import type { Repository } from 'typeorm';
import { toMassiveTicker } from '../client/massive/massive-ticker.js';
import { Currency } from './currency.enum.js';
import type { Security } from './security.entity.js';

/** USD 종목의 Massive 티커 → Security.id(ISIN). Massive 전 종목 응답을 security에 맞출 때 쓴다 */
export async function usdIdByMassiveTicker(
  securityRepository: Repository<Security>,
): Promise<Map<string, string>> {
  const securities = await securityRepository.find({
    select: { id: true, symbol: true },
    where: { currency: Currency.USD },
  });
  return new Map(
    securities.map(({ id, symbol }) => [toMassiveTicker(symbol), id]),
  );
}
