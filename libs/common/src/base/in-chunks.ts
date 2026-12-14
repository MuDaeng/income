/** 한 번에 insert·upsert할 최대 행 수 (MySQL placeholder·패킷 한도를 넘지 않도록) */
export const DB_WRITE_CHUNK = 1_000;

/** rows를 size개씩 나눠 write를 차례로 호출한다. 비어 있으면 호출하지 않는다 */
export async function forEachChunk<T>(
  rows: T[],
  size: number,
  write: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    await write(rows.slice(i, i + size));
  }
}
