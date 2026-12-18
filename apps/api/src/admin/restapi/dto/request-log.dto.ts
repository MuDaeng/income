import { ApiProperty } from '@nestjs/swagger';

export class RequestLogItemDto {
  @ApiProperty({ description: '요청 기록 id (커서 beforeId에 쓴다)' })
  id: number;

  @ApiProperty({ description: '요청 도착 시각' })
  requestedAt: Date;

  @ApiProperty({ type: String, nullable: true, description: '클라이언트 IP' })
  ip: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: '인증된 사용자 id (비로그인·인증 실패면 null)',
  })
  userId: number | null;

  @ApiProperty({ description: 'HTTP 메서드' })
  method: string;

  @ApiProperty({ description: '요청 경로와 쿼리 (/auth 경로는 쿼리 제거, 최대 2,048자)' })
  url: string;

  @ApiProperty({ description: '응답 상태코드' })
  status: number;

  @ApiProperty({ description: '도착부터 응답 완료까지(ms)' })
  durationMs: number;

  @ApiProperty({ type: String, nullable: true, description: 'User-Agent (최대 512자)' })
  userAgent: string | null;
}
