import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { webPushConfig } from '../../config/web-push.config.js';
import { WebPushClient } from './web-push.client.js';

@Module({
  imports: [ConfigModule.forFeature(webPushConfig)],
  providers: [WebPushClient],
  exports: [WebPushClient],
})
export class WebPushModule {}
