import type {
  ObjectLiteral,
  QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { DB_WRITE_CHUNK, forEachChunk } from './in-chunks.js';

/** 한 번에 insert할 최대 행 수 */
export const INSERT_CHUNK = DB_WRITE_CHUNK;

/** rows를 INSERT_CHUNK개씩 나눠 차례로 insert한다. 비어 있으면 호출하지 않는다 */
export async function insertInChunks<T extends ObjectLiteral>(
  repository: Repository<T>,
  rows: QueryDeepPartialEntity<T>[],
): Promise<void> {
  await forEachChunk(rows, INSERT_CHUNK, (chunk) => repository.insert(chunk));
}
