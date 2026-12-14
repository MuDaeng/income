import type {
  ObjectLiteral,
  QueryDeepPartialEntity,
  Repository,
} from 'typeorm';

/** 한 번에 insert할 최대 행 수 (MySQL placeholder·패킷 한도를 넘지 않도록) */
export const INSERT_CHUNK = 1_000;

/** rows를 INSERT_CHUNK개씩 나눠 차례로 insert한다. 비어 있으면 호출하지 않는다 */
export async function insertInChunks<T extends ObjectLiteral>(
  repository: Repository<T>,
  rows: QueryDeepPartialEntity<T>[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    await repository.insert(rows.slice(i, i + INSERT_CHUNK));
  }
}
