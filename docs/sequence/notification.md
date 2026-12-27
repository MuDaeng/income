# NotificationController (`/notifications`)

`apps/api/src/notification/restapi/notification.controller.ts` → `NotificationService`. 발송 규칙과 허용하는 푸시 서비스는 `docs/api/notifications.md`에 있다.

## GET /notifications/settings

알림을 쓸 수 있는지, 구독용 공개 키, 종류별 동의 상태를 조회한다.

- 인증: JWT(Bearer)
- 응답: 200 `NotificationSettingsResponse` (`BATCH_FAILED`는 관리자에게만)

```mermaid
sequenceDiagram
    participant C as Client
    participant NC as NotificationController
    participant NS as NotificationService
    participant NR as NotificationConsentRepository
    participant WP as WebPushClient
    participant DB as MySQL
    C->>NC: GET /notifications/settings → getSettings(user)
    NC->>NS: getSettings(user)
    NS->>NR: findBy({ userId })
    NR->>DB: SELECT notification_consent WHERE userId = ?
    NS->>WP: publicKey (서버에 키가 없으면 null)
    NS-->>NC: { enabled, publicKey, types } (행이 없는 종류는 agreed false)
    NC-->>C: 200 NotificationSettingsResponse
```

## PUT /notifications/consents

알림 종류 하나의 동의·철회를 저장한다.

- 인증: JWT(Bearer)
- 입력: body `updateNotificationConsentSchema` (`type`, `agreed`)
- 응답: 200 `NotificationConsentDto`

```mermaid
sequenceDiagram
    participant C as Client
    participant NC as NotificationController
    participant NS as NotificationService
    participant NR as NotificationConsentRepository
    participant DB as MySQL
    C->>NC: PUT /notifications/consents { type, agreed } → updateConsent(user, body)
    NC->>NS: updateConsent(user, body)
    alt BATCH_FAILED인데 관리자가 아님
        NS-->>C: 403 ForbiddenException
    end
    NS->>NR: findOneBy({ userId, type })
    NR->>DB: SELECT notification_consent
    alt 이미 같은 상태
        NS-->>NC: 지금 상태
    else 상태가 바뀜
        NS->>NR: upsertInChunks([...], ['userId', 'type'])
        NR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
        NS->>NR: findOneBy({ userId, type })
        NR->>DB: SELECT notification_consent
        NS-->>NC: { type, agreed, agreedAt }
    end
    NC-->>C: 200 NotificationConsentDto
```

## PUT /notifications/subscriptions

이 브라우저의 푸시 구독을 등록한다. 같은 브라우저를 다른 사용자가 등록했으면 내 것으로 바뀐다.

- 인증: JWT(Bearer)
- 입력: body `registerPushSubscriptionSchema` (`endpoint`는 알려진 푸시 서비스의 https 주소, `keys.p256dh`, `keys.auth`)
- 응답: 204

```mermaid
sequenceDiagram
    participant C as Client
    participant NC as NotificationController
    participant NS as NotificationService
    participant AW as AccountWriter
    participant PR as PushSubscriptionRepository
    participant DB as MySQL
    C->>NC: PUT /notifications/subscriptions → registerSubscription(user, body)
    NC->>NS: registerSubscription(user, body)
    Note over NS,DB: @Transactional()
    alt 서버에 키가 없음
        NS-->>C: 409 ConflictException
    end
    NS->>AW: lockOwner(userId)
    AW->>DB: SELECT user ... FOR UPDATE
    NS->>PR: delete({ endpointHash, userId: Not(userId) })
    PR->>DB: DELETE push_subscription (다른 사용자의 같은 구독)
    NS->>PR: find (내 다른 구독, 최근 등록 순)
    PR->>DB: SELECT push_subscription
    opt 이번 것까지 10개를 넘음
        NS->>PR: delete (오래된 것부터)
        PR->>DB: DELETE push_subscription
    end
    NS->>PR: upsertInChunks([...], ['userId', 'endpointHash'])
    PR->>DB: INSERT ... ON DUPLICATE KEY UPDATE
    NC-->>C: 204
```

## POST /notifications/subscriptions/delete

내 푸시 구독 하나를 지운다. 없거나 남의 구독이어도 204다.

- 인증: JWT(Bearer)
- 입력: body `deletePushSubscriptionSchema` (`endpoint`)
- 응답: 204

```mermaid
sequenceDiagram
    participant C as Client
    participant NC as NotificationController
    participant NS as NotificationService
    participant PR as PushSubscriptionRepository
    participant DB as MySQL
    C->>NC: POST /notifications/subscriptions/delete { endpoint } → deleteSubscription(user, body)
    NC->>NS: deleteSubscription(user, body)
    NS->>PR: delete({ userId, endpointHash })
    PR->>DB: DELETE push_subscription
    NC-->>C: 204
```

## POST /notifications/test

내 모든 기기로 시험 알림을 보낸다. 동의와 상관없고 발송 기록을 남기지 않는다.

- 인증: JWT(Bearer), 분당 5회
- 응답: 200 `NotificationTestResponse` (`sent`, `expired`, `failed` 기기 수)

```mermaid
sequenceDiagram
    participant C as Client
    participant NC as NotificationController
    participant NS as NotificationService
    participant SD as NotificationSender
    participant PR as PushSubscriptionRepository
    participant WP as WebPushClient
    participant PS as 푸시 서비스
    participant DB as MySQL
    C->>NC: POST /notifications/test → sendTest(user)
    NC->>NS: sendTest(user)
    alt 서버에 키가 없음
        NS-->>C: 409 ConflictException
    end
    NS->>SD: sendToDevices(userId, message)
    SD->>PR: findBy({ userId })
    PR->>DB: SELECT push_subscription
    loop 기기마다 (동시에)
        SD->>WP: send(subscription, message)
        WP->>PS: POST endpoint (암호화한 본문, 10초 제한)
        WP-->>SD: SENT / EXPIRED(404·410) / FAILED
        opt EXPIRED
            SD->>PR: delete({ userId, endpointHash })
            PR->>DB: DELETE push_subscription
        end
    end
    SD-->>NS: { sent, expired, failed }
    NC-->>C: 200 NotificationTestResponse
```
