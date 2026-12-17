import type { QueryDeepPartialEntity, Repository } from 'typeorm';
import type { BaseTimeEntity } from './base-time.entity.js';
import { DB_WRITE_CHUNK, forEachChunk } from './in-chunks.js';
import { currentRequestIp } from './request-ip.context.js';

/** 한 번에 upsert할 최대 행 수 */
export const UPSERT_CHUNK = DB_WRITE_CHUNK;

/**
 * rows를 UPSERT_CHUNK개씩 나눠 차례로 upsert한다. 비어 있으면 호출하지 않는다.
 * repository.upsert는 넘긴 행에 있는 컬럼만 덮어써서 RequestIpSubscriber가 나중에 채운 updatedIp가 빠지므로 여기서 넣는다
 * (createdIp는 넣지 않아 이미 있는 행의 값이 유지된다). 그래서 한 행이라도 repository.upsert 대신 이것을 쓴다
 */
export async function upsertInChunks<T extends BaseTimeEntity>(
  repository: Repository<T>,
  rows: QueryDeepPartialEntity<T>[],
  conflictPaths: string[],
): Promise<void> {
  const updatedIp = currentRequestIp();
  await forEachChunk(rows, UPSERT_CHUNK, (chunk) =>
    repository.upsert(
      chunk.map((row) => ({ ...row, updatedIp })),
      conflictPaths,
    ),
  );
}
