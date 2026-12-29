# income

국내(KOSPI·KOSDAQ)·미국(NYSE·NASDAQ·AMEX) 주식과 ETF의 매수·매도 내역을 기록하고, 보유 잔고의 평가금액·수익률과 배당금을 원화 기준으로 보여주는 자산 관리 서비스의 백엔드입니다.

- API: `https://api.mudaeng.online`
- 프론트엔드: `https://www.mudaeng.online`

## 주요 기능

- **Google 로그인**: Google OAuth 후 JWT 액세스 토큰과 httpOnly 쿠키의 리프레시 토큰(재발급 시 교체)으로 인증
- **종목 검색**: 종목코드(심볼) 또는 종목명으로 검색하고, 종목별 일별 시세·월별 주당 배당금 조회
- **잔고 관리**: 계좌(증권사·계좌타입)별 매수 등록, 매도·일괄매도(최근 매수분부터) 처리, 구매 환율 수정·계좌 이동, 잘못 등록한 매수분 삭제, 매수 내역 조회
- **계좌**: 사용자별 계좌(증권사 + 일반·ISA·IRP·연금저축) 생성·목록·삭제·계좌 타입 변경. 매수 시 그 증권사 계좌가 없으면 일반 계좌를 자동 생성
- **Toss 거래내역 가져오기**: Toss 거래내역(매수·매도·입출고)으로 지정한 Toss 계좌 잔고를 한 번에 다시 등록 (체결일 = 결제일 − 2거래일). 주식 빌려주기 출고·반환은 자동 상쇄하고, 반환되지 않은 출고는 대여 중 목록으로 돌려줘 사용자가 실제 출고로 확정할 수 있음
- **통합잔고**: 종목별 매입평균가·평가금액·수익률과 한국/미국/전체 합계 (USD는 최신 환율로 원화 환산)
- **배당금 내역**: 배당락일 전날 보유수량 × 주당배당금, 월별·기간 합계, 세전·세후 (일반 계좌만 원천징수 반영, USD는 지급일 환율로 원화 환산, 계좌별 금액이 0.01달러 미만인 USD 배당은 그 계좌에 지급되지 않은 것으로 제외, 관리자가 지정한 감액배당(비과세) 기간에 배당 기준일이 들어가는 배당은 세금 0)
- **배당 지표**: 보유 종목별 최근 12개월 주당 배당, 예상 연배당, YOC(매입가 대비 배당률), 현재 배당률, 배당 성장률 (상장 1년 남짓한 국내 종목은 회당 평균으로 비교)
- **예상 배당과 목표**: 이번 달부터 12개월 월별 예상 배당(이번 달 지급분 + 공시된 배당 + 지난 지급 기록으로 추정), 월평균 세후 배당, 월 배당 목표 저장
- **세금 적립**: 개인사업자의 종합소득세 적립액과 월 남는 돈 추정, 금융소득(이자·배당) 연말 예상과 2,000만 원을 넘을 때의 추가 세금 추정
- **기간 수익률**: 기간 말 평가수익 + 기간 배당금, 원금 대비 수익금·수익률 (매수 시점 환율 기준이라 환차익 포함)
- **월별 잔고**: 월말별 원금·평가금액·누적 배당금
- **주식 분할·병합 반영**: 분할만으로 평가금액·원금·수익률·배당이 바뀌지 않게 수량을 시세 날짜 기준으로 환산 (미국은 Massive, 국내 액면분할은 KIS에서 자동 수집, ETF 분할·무상증자는 관리자가 등록)
- **알림**: 배당락일 직전 거래일, 배당 지급 예정일, 배당 감소 공시를 웹 푸시로 알림 (종류별로 동의한 사용자만, 관리자는 배치 실패 알림도. `.env`에 VAPID 키가 없으면 꺼짐)
- **관리자**: 배치 실행 이력, 종목별 국내 시세 조회 이력, 감액배당(비과세) 기간 지정, 고배당기업 지정, 주식 분할·병합 등록 (`admin` 권한 사용자만)
- **데이터 자동 수집**: 매일 종목 목록·국내/미국 시세·환율·미국 배당·미국 주식 분할을 가져오는 배치, 조회 시 국내 배당·액면분할을 하루 한 번 갱신하고 국내·미국 시세 하루치를 KIS로 보충(미국은 배치 전 오전 공백을 채움)(전량 매도 후 1년이 지난 종목은 갱신하지 않음) (API에는 수집용 엔드포인트가 없음)
- **보안**: Google 로그인 CSRF 방지(state 쿠키), IP별 요청 수 제한(기본 분당 100회, 인증·공개 조회 API는 더 낮게)

## 기술 스택

- NestJS 12 (모노레포, ESM), TypeScript, rspack
- MySQL + TypeORM (`typeorm-transactional`), decimal.js로 금액 계산
- Zod 요청 검증, Swagger (`/api-docs`, 운영 환경에서는 비활성)
- Passport (Google OAuth 2.0, JWT), `@nestjs/schedule`, `@nestjs/throttler`
- Vitest, oxlint
- 배포: `master` push마다 GitHub Actions가 lint·타입·테스트·빌드·migration을 검사하고, 통과하면 DB migration을 실행한 뒤 배포 (PR은 검사만). self-hosted runner → AWS Lightsail 서울 (pm2 + Nginx), DB는 Lightsail 관리형 MySQL. 구성도: `docs/architecture/architecture.png` (원본 `architecture.drawio`)
- 요청 모니터링: GoAccess 대시보드 `https://api.mudaeng.online/goaccess/` (Google 로그인, oauth2-proxy가 허용 이메일만 통과. nginx access log 기반 IP·URL·상태코드). 줄 단위(IP·URL·상태)로 보려면 Logdy `https://api.mudaeng.online/logdy/` (같은 Google 로그인). 스캐너·SSH 로그인 실패는 fail2ban이 차단. 설치는 `deploy/nginx/api.mudaeng.online.conf` 상단

## 외부 데이터

| 제공처 | 용도 |
|---|---|
| Toss Open API | 국내·미국 상장 종목 목록 |
| Massive | USD/KRW 환율, 미국 일별 시세, 미국 배당, 미국 주식 분할 (최근 2년치) |
| 공공데이터포털 (금융위원회) | 국내 주식·ETF 일별 시세 |
| 한국투자증권 Open API | 국내 배당 일정, 국내 액면분할·병합 일정, 국내·미국 일별 시세 하루치 보충 |

## 구조

```
apps/
  api/     HTTP API (admin, auth, balance, notification, security, user)
  batch/   매일 도는 수집·정리 작업 (HTTP 없음)
  migration/  DB migration 실행·확인 명령
libs/
  common/  DB 설정, TypeORM 엔티티, 외부 API 클라이언트, JWT 발급, 수집 로직,
           공통 헬퍼(날짜 계산, 통화별 버림, 나눠서 upsert) (api·batch 공용)
deploy/    Nginx 설정, GoAccess·oauth2-proxy·Logdy systemd 유닛, Logdy 열 설정, fail2ban 필터·jail
```

### 배치 작업 (Asia/Seoul)

| 시각 | 작업 | 내용 |
|---|---|---|
| 00:00 | `expired-tokens` | 만료된 로그인 세션(리프레시 토큰) 삭제 |
| 04:00 | `request-log-cleanup` | 90일 지난 API 요청 기록·알림 발송 기록 삭제 |
| 08:00 | `overseas-securities` | 미국 상장 종목 목록 |
| 08:30 | `notifications` | 배당락일·지급 예정·배당 감소 웹 푸시 알림 |
| 13:30 | `domestic-daily-prices` | 국내 주식·ETF 일별 시세 (오늘~4일 전, data.go.kr) |
| 14:30 | `us-daily-prices` | 미국 일별 시세 (최근 7일) + 미국 배당 (배당락일 7일 전 ~ 1년 후) + 미국 주식 분할 (최근 2년 + 예정) |
| 16:00 | `exchange-rates` | USD/KRW 환율 (최근 7일) |
| 17:00 | `domestic-securities` | 국내 상장 종목 목록 |

`us-dividends-backfill`은 스케줄 없이 `--run=us-dividends-backfill`로 미국 배당 2년 전 ~ 1년 후를 한 번 적재합니다. `us-daily-prices-backfill`은 `--run=us-daily-prices-backfill`로 미국 시세 최근 2년을 분할을 반영하지 않은 실제 가격으로 다시 적재합니다(분할 반영 기능 배포 후 한 번).

실패한 작업은 로그를 남기고 동의한 관리자에게 알린 뒤 프로세스는 계속 돕니다. 실행마다 결과가 `batch_history` 테이블에 남습니다.

## API

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/auth/google` | Google 로그인 시작 |
| GET | `/auth/google/callback` | 로그인 완료, 리프레시 토큰 쿠키 발급 후 프론트엔드로 리다이렉트 |
| POST | `/auth/access` | 로그인 직후 액세스 토큰 발급 |
| POST | `/auth/reissue` | 액세스·리프레시 토큰 재발급 |
| GET | `/auth/me` | 내 정보 |
| POST | `/accounts` | 계좌 생성 (증권사 필수, 계좌 타입 생략 시 일반) |
| GET | `/accounts` | 내 계좌 목록 (`securityCompany`를 주면 그 증권사 계좌만) |
| DELETE | `/accounts/:id` | 계좌 삭제 (매수 내역이 남아 있으면 거절 — 먼저 다른 계좌로 옮기거나 삭제) |
| PATCH | `/accounts/:id/type` | 계좌 타입 변경 (일반·ISA·IRP·연금저축) |
| GET | `/securities` | 종목 검색 |
| GET | `/daily-securities` | 종목 일별 시세 (from·to 생략 가능, 응답 to는 생략하면 오늘, 가격은 분할 미반영 + 환산용 `splits`) |
| GET | `/dividends` | 종목 월별 1주당 현금배당금 (`adjustedAmount`는 현재 주식 수 기준) |
| POST | `/balance` | 매수 등록 (증권사 `securityCompany` 필수, `accountId` 선택 — 없으면 그 증권사 첫 계좌, 그것도 없으면 일반 계좌 생성) |
| POST | `/balance/sale` | 매도 등록 (`salePrice`·`saleExchangeRate` 선택, 매도가를 생략하면 조회할 때 매도일 종가로 추정) |
| POST | `/balance/sale/bulk` | 계좌별 일괄매도 (매수일 최근 순, `salePrice`·`saleExchangeRate` 선택) |
| POST | `/balance/toss` | Toss 거래내역으로 Toss 계좌 잔고 일괄 재등록 (`accountId` 선택, 주식 빌려주기 출고·반환 자동 상쇄, 실제 출고는 `confirmedTransfersOut`로 지정) |
| POST | `/balance/kis` | 한국투자증권 주문체결내역(trgetter `GET /tr/kis`의 계좌 하나)으로 한국투자증권 계좌 잔고 일괄 재등록 (`accountId` 선택, 계좌마다 호출, USD 구매 환율은 주문일 환율) |
| POST | `/balance/kiwoom` | 키움증권 매매 거래내역(trgetter `GET /tr/kiwoom`)으로 키움증권 계좌 잔고 일괄 재등록 (`accountId` 선택, 계좌마다 호출, ISIN으로 종목 매칭, 국내는 체결일 기준, USD 구매 환율은 거래일 환율) |
| GET | `/balance` | 통합잔고 (`accountId`를 주면 그 계좌만) |
| GET | `/balance/purchases` | 종목 매수 내역 (원금 `purchaseAmount`, 매도분은 매도가와 매매손익, `adjustedAmount`·`adjustedPrice`는 분할 반영, `accountId`를 주면 그 계좌만) |
| PATCH | `/balance/purchases` | 매수분 구매 환율 수정 |
| PATCH | `/balance/purchases/sale` | 매도분 매도가·매도 환율 수정 (`salePrice: null`이면 다시 추정) |
| PATCH | `/balance/purchases/account` | 매수분을 내 다른 계좌로 이동 (타사 이전 등) |
| DELETE | `/balance/purchases` | 매수 내역 삭제 |
| GET | `/balance/dividends` | 배당금 내역, 세전·세후, 지급 예정 배당은 `scheduled`로 분리 (from·to 생략 가능, to를 생략해도 지급 예정까지 조회하고 응답 to는 오늘, 일반 계좌만 국내 15.4%·미국 15% 과세, `accountId`를 주면 그 계좌 보유분만) |
| GET | `/balance/dividend-metrics` | 배당 지표: 보유 종목별 최근 12개월 주당 배당·예상 연배당·YOC·현재 배당률·배당 성장률(세전, 상장 1년 남짓한 국내 종목은 회당 평균 비교, 현재 배당률은 국내 종목 15:30 전이면 전날·미국 종목은 하루 전(미국 거래일) 종가 기준) (`accountId`를 주면 그 계좌만) |
| GET | `/balance/dividend-forecast` | 이번 달부터 12개월 예상 배당: 이번 달에 지급된 배당, 공시된 배당(확정), 지급 기록으로 추정한 배당을 월별로, 세전·세후, 월평균 세후 배당 (`accountId`를 주면 그 계좌만) |
| GET | `/dividend-goal` | 월 배당 목표 (세후, 없으면 `null`) |
| PUT | `/dividend-goal` | 월 배당 목표 저장 (`{ monthlyAmount }`, `null`이면 삭제) |
| GET | `/tax-reserve` | 세금 적립 추정: 설정·계약·월 지출, 종합소득세 적립액, 금융소득 연말 예상과 2,000만 원 초과 시 추가 세금, 고배당 분리과세 비교, 늘어나는 건강보험료 (`year` 생략 = 올해) |
| PUT | `/tax-reserve` | 그 연도의 세금 적립 설정 저장과 계약·월 지출 목록 교체 (`otherFinancialIncome`·`healthInsuranceType`을 생략하면 저장된 값 유지) |
| GET | `/balance/monthly` | 월말별 원금·평가금액·누적 매매손익·누적배당금 (from~to 년월, 이번 달은 오늘 기준, 국내 종목은 15:30 전이면 전날 종가, 미국 종목은 기준일 하루 전(미국 거래일) 종가, `accountId`를 주면 그 계좌만) |
| GET | `/balance/returns` | 기간 수익률: 시작일 전 매수분은 시작일 전날 종가, 시작일 당일·기간 중 매수분은 원금을 기준금액으로 한 수익금·수익률과 기간 배당·매매손익, 세전·세후 (from·to 생략 가능: from 생략 = 처음부터(기준금액 = 원금), to 생략 = 오늘. 국내 종목은 15:30 전이면 전날 종가, 미국 종목은 시작·종료일 하루 전(미국 거래일) 종가라 어제~오늘이면 어젯밤 미국장 하루치, `accountId`를 주면 그 계좌만) |
| GET | `/balance/capital-gains` | 해외주식 양도소득세 추정 (`year` 생략 = 올해, 결제일 기준 연도, 일반 계좌 USD 종목, 계좌별 선입선출, 연 250만원 공제 후 22%, 수수료 미반영) |
| GET | `/notifications/settings` | 알림 사용 가능 여부, 구독용 공개 키, 종류별 동의 상태 |
| PUT | `/notifications/consents` | 알림 종류 하나의 동의·철회 (`{ type, agreed }`) |
| PUT | `/notifications/subscriptions` | 이 브라우저의 푸시 구독 등록 (`PushSubscription.toJSON()`) |
| POST | `/notifications/subscriptions/delete` | 내 푸시 구독 삭제 (`{ endpoint }`) |
| POST | `/notifications/test` | 내 모든 기기로 시험 알림 (분당 5회) |
| GET | `/admin/batch-histories` | 배치 실행 이력 (관리자) |
| GET | `/admin/security-searches/price` | 종목별 국내 시세 조회 이력 (관리자) |
| GET | `/admin/client-tokens` | 외부 API 토큰 마지막 갱신 시각 (관리자, `clientType`·`updatedAt`) |
| GET | `/admin/tax-free-dividends` | 감액배당(비과세) 지정 목록 (관리자) |
| POST | `/admin/tax-free-dividends` | 감액배당(비과세) 기간 등록 (관리자, `{ securityId, from, to?, memo? }`, KRW 종목만, 배당 기준일 기준) |
| DELETE | `/admin/tax-free-dividends` | 감액배당(비과세) 기간 삭제 (관리자, `?securityId&from`) |
| GET | `/admin/high-dividend-companies` | 고배당기업 지정 목록 (관리자) |
| POST | `/admin/high-dividend-companies` | 고배당기업 등록 (관리자, `{ securityId, year, memo? }`, 원화 개별주식만, 배당 지급연도 2026~2029) |
| DELETE | `/admin/high-dividend-companies` | 고배당기업 지정 삭제 (관리자, `?securityId&year`) |
| GET | `/admin/stock-splits` | 주식 분할·병합 목록, 자동 수집분 포함 (관리자) |
| POST | `/admin/stock-splits` | 주식 분할·병합 등록 (관리자, `{ securityId, effectiveDate, ratioFrom, ratioTo }`, 옛 `ratioFrom`주 → 새 `ratioTo`주) |
| DELETE | `/admin/stock-splits` | 직접 등록한 분할·병합 삭제 (관리자, `?securityId&effectiveDate`, 자동 수집분은 400) |

관리자 권한은 DB에서만 부여합니다: `INSERT INTO user_rule (id, rule) VALUES (<userId>, 'admin');` (다음 토큰 발급부터 적용)

요청·응답 형식은 로컬 실행 후 Swagger UI(`http://localhost:8080/api-docs`)에서 볼 수 있습니다.

## 실행

```bash
npm install

# API (기본 포트 8080)
npm run start:dev

# 배치
npm run start:batch:dev

# 배치 작업 하나만 바로 실행하고 종료 (빌드 후)
npm run build:batch
node dist/apps/batch/main --run=exchange-rates
# --run=exchange-rates | domestic-securities | overseas-securities | notifications | us-daily-prices | us-dividends-backfill | us-daily-prices-backfill | domestic-daily-prices | expired-tokens | request-log-cleanup
```

MySQL과 루트의 `.env`가 필요합니다. 주요 항목:

- DB: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL` (운영 `true`: Lightsail 관리형 DB는 SSL 접속만 허용, AWS RDS CA로 인증서 검증. 로컬 MySQL은 비워 둠)
- 서버: `PORT`, `HOST`, `API_URL`, `FRONTEND_URL1`, `FRONTEND_URL2`, `NODE_ENV`
- 인증: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`
- 외부 API: `TOSS_CLIENT_ID`, `TOSS_CLIENT_SECRET`, `MASSIVE_API_KEY`, `DATA_GO_KR_SERVICE_KEY`, `KIS_CLIENT_ID`, `KIS_CLIENT_SECRET`
- 웹 푸시: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`(`npx web-push generate-vapid-keys`로 만들고 환경마다 다르게), `VAPID_SUBJECT`(연락처, `https:` 또는 `mailto:` 주소). 하나라도 없으면 알림이 꺼짐

DB 스키마는 migration(`libs/common/src/migration/`)으로만 바뀝니다. 로컬에서는 앱이 기동할 때 밀린 migration을 실행하고, 운영에서는 배포가 앱을 다시 띄우기 전에 실행합니다. 기동할 때 DB 연결에 실패하면 계속 다시 시도하고, 시도할 때마다 실제 오류(Access denied, SSL 거부 등)를 로그에 남깁니다.

엔티티를 바꾸면 migration을 만듭니다.

```bash
npm run migration:run                         # 밀린 migration 실행 + 스키마가 엔티티와 같은지 확인
npm run migration:generate -- AddStockSplit   # 차이로 파일 생성 → SQL 확인 → migration/index.ts에 추가
npm run migration:check                       # 확인만
```

이름이나 타입을 바꾸면 생성된 SQL이 컬럼을 지우고 새로 만들 수 있으니 꼭 확인합니다. 외래키가 걸린 PK를 바꾸는 방법은 `.claude/skills/entity-pk-migration/SKILL.md`에 있습니다.

## 빌드·테스트

```bash
npm run build        # dist/apps/api
npm run build:batch  # dist/apps/batch
npm run lint
npm test
```
