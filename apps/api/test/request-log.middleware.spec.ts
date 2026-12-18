import {
  Controller,
  Get,
  HttpCode,
  InternalServerErrorException,
  Logger,
  MiddlewareConsumer,
  Module,
  NestModule,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard, PassportModule } from '@nestjs/passport';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { authConfig, RequestLogWriter, TokenProvider } from '@app/common';
import { JwtStrategy } from '../src/auth/restapi/jwt.strategy.js';
import { RefreshTokenContext } from '../src/auth/restapi/refresh-token.context.js';
import { RefreshTokenGuard } from '../src/auth/restapi/refresh-token.guard.js';
import { RequestLogMiddleware } from '../src/request-log.middleware.js';

const ACCESS_SECRET = 'test-access-secret';

@Controller()
class LogController {
  @Get('public')
  publicRoute(): { ok: true } {
    return { ok: true };
  }

  @Get('me')
  @UseGuards(AuthGuard('jwt'))
  me(): { ok: true } {
    return { ok: true };
  }

  @Post('auth/reissue')
  @HttpCode(200)
  @UseGuards(RefreshTokenGuard)
  reissue(): { ok: true } {
    return { ok: true };
  }

  @Get('auth/google/callback')
  callback(): { ok: true } {
    return { ok: true };
  }

  @Get('fail')
  fail(): never {
    throw new InternalServerErrorException('boom');
  }
}

const insert = vi.fn();
const verifyRefreshToken = vi.fn();

@Module({
  imports: [PassportModule],
  controllers: [LogController],
  providers: [
    JwtStrategy,
    RefreshTokenGuard,
    { provide: authConfig.KEY, useValue: { jwtAccessSecret: ACCESS_SECRET } },
    { provide: TokenProvider, useValue: { verifyRefreshToken } },
    { provide: RefreshTokenContext, useValue: { set: vi.fn() } },
    { provide: RequestLogWriter, useValue: { insert } },
  ],
})
class LogModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestLogMiddleware).forRoutes('*path');
  }
}

describe('RequestLogMiddleware', () => {
  let app: NestExpressApplication;
  let warn: ReturnType<typeof vi.spyOn>;

  /** 응답이 끝난 뒤 insert된 한 행 */
  const loggedRow = async () => {
    await vi.waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    return insert.mock.calls[0][0] as Record<string, unknown>;
  };

  beforeEach(async () => {
    insert.mockReset();
    insert.mockResolvedValue(undefined);
    verifyRefreshToken.mockReset();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({ imports: [LogModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    // main.ts와 같은 설정
    app.set('trust proxy', 1);
    app.use(cookieParser());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  it('JWT로 인증된 요청은 access token의 사용자 id와 요청 정보를 남긴다', async () => {
    const token = new JwtService().sign(
      { sub: 7, rules: [] },
      { secret: ACCESS_SECRET },
    );

    await request(app.getHttpServer())
      .get('/me?x=1')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.9')
      .set('User-Agent', 'vitest-agent')
      .expect(200);

    const row = await loggedRow();
    expect(row).toMatchObject({
      ip: '203.0.113.9',
      userId: 7,
      method: 'GET',
      url: '/me?x=1',
      status: 200,
      userAgent: 'vitest-agent',
    });
    expect(row.requestedAt).toBeInstanceOf(Date);
    expect(row.durationMs).toEqual(expect.any(Number));
  });

  it('refresh token 경로는 RefreshTokenGuard가 검증한 sub를 남긴다', async () => {
    verifyRefreshToken.mockResolvedValue({ sub: 9 });

    await request(app.getHttpServer())
      .post('/auth/reissue')
      .set('Cookie', 'refreshToken=token-value')
      .expect(200);

    expect(await loggedRow()).toMatchObject({
      userId: 9,
      url: '/auth/reissue',
      status: 200,
    });
  });

  it('비로그인 요청은 userId null', async () => {
    await request(app.getHttpServer()).get('/public').expect(200);

    expect(await loggedRow()).toMatchObject({ userId: null, status: 200 });
  });

  it('guard가 막은 401도 남긴다 (userId null)', async () => {
    await request(app.getHttpServer()).get('/me').expect(401);

    expect(await loggedRow()).toMatchObject({
      userId: null,
      url: '/me',
      status: 401,
    });
  });

  it('없는 라우트 404와 500도 남긴다', async () => {
    await request(app.getHttpServer()).get('/nothing-here').expect(404);
    expect(await loggedRow()).toMatchObject({ url: '/nothing-here', status: 404 });

    insert.mockClear();
    await request(app.getHttpServer()).get('/fail').expect(500);
    expect(await loggedRow()).toMatchObject({ url: '/fail', status: 500 });
  });

  it('/auth 경로는 쿼리(code·state)를 지우고, 다른 경로는 쿼리를 남긴다', async () => {
    await request(app.getHttpServer())
      .get('/auth/google/callback?code=secret-code&state=abc')
      .expect(200);

    expect(await loggedRow()).toMatchObject({ url: '/auth/google/callback' });
  });

  it('url·User-Agent는 최대 길이로 자른다', async () => {
    await request(app.getHttpServer())
      .get(`/public?q=${'a'.repeat(3000)}`)
      .set('User-Agent', 'u'.repeat(600))
      .expect(200);

    const row = await loggedRow();
    expect((row.url as string).length).toBe(2048);
    expect((row.userAgent as string).length).toBe(512);
  });

  it('OPTIONS 요청은 남기지 않는다', async () => {
    await request(app.getHttpServer()).options('/public');
    await request(app.getHttpServer()).get('/public').expect(200);

    // GET 한 건만 남는다
    expect(await loggedRow()).toMatchObject({ method: 'GET' });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('기록 저장이 실패해도 응답은 정상이고 경고 로그만 남긴다', async () => {
    insert.mockRejectedValue(new Error('DB down'));

    const response = await request(app.getHttpServer()).get('/public');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('DB down')),
    );
  });
});
