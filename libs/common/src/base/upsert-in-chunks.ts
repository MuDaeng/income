import type {
  ObjectLiteral,
  QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { DB_WRITE_CHUNK, forEachChunk } from './in-chunks.js';

/** 한 번에 upsert할 최대 행 수 */
export const UPSERT_CHUNK = DB_WRITE_CHUNK;

/** rows를 UPSERT_CHUNK개씩 나눠 차례로 upsert한다. 비어 있으면 호출하지 않는다 */
export async function upsertInChunks<T extends ObjectLiteral>(
  repository: Repository<T>,
  rows: QueryDeepPartialEntity<T>[],
  conflictPaths: string[],
): Promise<void> {
  await forEachChunk(rows, UPSERT_CHUNK, (chunk) =>
    repository.upsert(chunk, conflictPaths),
  );
}
