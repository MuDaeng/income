import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * API 요청 기록 (요청 1번 = 1행). api의 RequestLogMiddleware가 응답이 끝날 때 남기고, 배치가 90일 지난 행을 지운다.
 * 요청·응답 본문은 남기지 않는다. requestedAt이 시각을 담으므로 BaseTimeEntity는 쓰지 않는다.
 */
@Entity()
@Index(['requestedAt'])
@Index(['ip', 'requestedAt'])
@Index(['userId', 'requestedAt'])
export class RequestLog {
  @PrimaryGeneratedColumn()
  id: number;

  /** 요청 도착 시각 */
  @Column({ type: 'datetime' })
  requestedAt: Date;

  /** 클라이언트 IP (req.ip, Nginx 뒤 실제 IP) */
  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  /** 인증된 사용자 id (User.id, 관계 없음). 비로그인이면 null */
  @Column({ type: 'int', nullable: true })
  userId: number | null;

  @Column({ type: 'varchar', length: 10 })
  method: string;

  /** 요청 경로와 쿼리. /auth 경로는 쿼리를 지운다 */
  @Column({ type: 'varchar', length: 2048 })
  url: string;

  /** 최종 응답 상태코드 */
  @Column({ type: 'smallint' })
  status: number;

  /** 도착부터 응답 완료까지(ms) */
  @Column({ type: 'int' })
  durationMs: number;

  @Column({ type: 'varchar', length: 512, nullable: true })
  userAgent: string | null;
}
