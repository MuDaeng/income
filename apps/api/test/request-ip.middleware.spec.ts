import { Controller, Get, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { currentRequestIp } from '@app/common';
import { RequestIpMiddleware } from '../src/request-ip.middleware.js';

@Controller()
class IpController {
  @Get('ip')
  async ip(): Promise<{ ip: string | null }> {
    await Promise.resolve();
    return { ip: currentRequestIp() };
  }
}

@Module({ controllers: [IpController] })
class IpModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIpMiddleware).forRoutes('*path');
  }
}

describe('RequestIpMiddleware', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [IpModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    // main.ts와 같은 설정
    app.set('trust proxy', 1);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('Nginx가 붙인 마지막 X-Forwarded-For를 쓰고, 클라이언트가 꾸며 보낸 앞 값은 쓰지 않는다', async () => {
    const response = await request(app.getHttpServer())
      .get('/ip')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.9');
    expect(response.body).toEqual({ ip: '203.0.113.9' });
  });
});
