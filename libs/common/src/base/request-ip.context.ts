import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage<string | null>();

/** run과 그 안에서 이어지는 비동기 작업 동안 ip를 현재 요청의 클라이언트 IP로 둔다 */
export const runWithRequestIp = <T>(ip: string | null, run: () => T): T =>
  storage.run(ip, run);

/** 현재 요청의 클라이언트 IP. 요청 밖(배치, 기동 중)이면 null */
export const currentRequestIp = (): string | null => storage.getStore() ?? null;
