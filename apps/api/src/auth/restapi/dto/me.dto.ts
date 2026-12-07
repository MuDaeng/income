import { ApiProperty } from '@nestjs/swagger';

/** 로그인한 사용자 (GET /auth/me) */
export class MeResponse {
  @ApiProperty({ description: '사용자 id' })
  id: number;

  @ApiProperty({ description: '생성 시각' })
  createdAt: Date;

  @ApiProperty({ description: '수정 시각' })
  updatedAt: Date;
}
