import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/restapi/current-user.decorator.js';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { NOTIFICATION_TEST_THROTTLE } from '../../rate-limit.js';
import {
  NotificationConsentDto,
  NotificationSettingsResponse,
  NotificationTestResponse,
} from './dto/notification.dto.js';
import {
  type DeletePushSubscriptionRequest,
  deletePushSubscriptionSchema,
  type RegisterPushSubscriptionRequest,
  registerPushSubscriptionSchema,
  type UpdateNotificationConsentRequest,
  updateNotificationConsentSchema,
} from './dto/notification.schema.js';
import { NotificationService } from './notification.service.js';

@ApiTags('notification')
@Controller('notifications')
@UseGuards(AuthGuard('jwt'))
@ApiBearerAuth()
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get('settings')
  @ApiOperation({ summary: '알림 사용 가능 여부, 구독용 공개 키, 종류별 동의 상태' })
  @ApiOkResponse({ type: NotificationSettingsResponse })
  getSettings(
    @CurrentUser() user: AuthUser,
  ): Promise<NotificationSettingsResponse> {
    return this.notificationService.getSettings(user);
  }

  @Put('consents')
  @ApiOperation({
    summary: '알림 종류 하나의 동의·철회 (BATCH_FAILED는 관리자만, 아니면 403)',
  })
  @ApiOkResponse({ type: NotificationConsentDto })
  updateConsent(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateNotificationConsentSchema })
    body: UpdateNotificationConsentRequest,
  ): Promise<NotificationConsentDto> {
    return this.notificationService.updateConsent(user, body);
  }

  @Put('subscriptions')
  @HttpCode(204)
  @ApiOperation({
    summary:
      '이 브라우저의 푸시 구독 등록 (PushSubscription.toJSON() 그대로. 다른 사용자가 등록한 같은 구독은 지운다. 서버에 키가 없으면 409)',
  })
  @ApiNoContentResponse()
  registerSubscription(
    @CurrentUser() user: AuthUser,
    @Body({ schema: registerPushSubscriptionSchema })
    body: RegisterPushSubscriptionRequest,
  ): Promise<void> {
    return this.notificationService.registerSubscription(user, body);
  }

  /** 구독 주소가 요청 기록(url)에 남지 않도록 DELETE 쿼리 대신 본문으로 받는다 */
  @Post('subscriptions/delete')
  @HttpCode(204)
  @ApiOperation({
    summary: '내 푸시 구독 하나 삭제 (로그아웃·알림 끄기). 없거나 남의 구독이어도 204',
  })
  @ApiNoContentResponse()
  deleteSubscription(
    @CurrentUser() user: AuthUser,
    @Body({ schema: deletePushSubscriptionSchema })
    body: DeletePushSubscriptionRequest,
  ): Promise<void> {
    return this.notificationService.deleteSubscription(user, body);
  }

  @Post('test')
  @HttpCode(200)
  @Throttle(NOTIFICATION_TEST_THROTTLE)
  @ApiOperation({
    summary: '내 모든 기기로 시험 알림 (동의와 무관, 분당 5회, 서버에 키가 없으면 409)',
  })
  @ApiOkResponse({ type: NotificationTestResponse })
  sendTest(@CurrentUser() user: AuthUser): Promise<NotificationTestResponse> {
    return this.notificationService.sendTest(user);
  }
}
