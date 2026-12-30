import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  addDays,
  addYears,
  BatchHistoryWriter,
  BatchStatus,
  DomesticDailyPriceFetcher,
  DOMESTIC_MARKETS,
  errorMessage,
  ExchangeRateFetcher,
  MarketHolidayFetcher,
  NotificationLogWriter,
  OVERSEAS_MARKETS,
  parseKstDateTime,
  RequestLogWriter,
  SecurityFetcher,
  SEOUL_TIME_ZONE,
  todayIn,
  todayInSeoul,
  todayUtc,
  US_EASTERN_TIME_ZONE,
  TokenProvider,
  UsDailyPriceFetcher,
  UsDividendFetcher,
  UsStockSplitFetcher,
} from '@app/common';
import { BatchFailureNotifier } from '../notification/batch-failure.notifier.js';
import { DividendNotifier } from '../notification/dividend.notifier.js';
import { HeldDividendRefresher } from '../security/held-dividend.refresher.js';

/** 모든 잡의 실행 시각 기준 */
export const BATCH_TIME_ZONE = SEOUL_TIME_ZONE;
/** 환율은 최근 이만큼을 매일 다시 받는다 (빠진 날·덜 닫힌 바를 다음 실행 때 보정) */
export const EXCHANGE_RATE_LOOKBACK_DAYS = 7;
/** 미국 시세도 최근 이만큼을 매일 다시 받는다 (휴장일·늦게 확정된 바 보정, Massive 호출은 평일 수만큼) */
export const US_DAILY_PRICE_LOOKBACK_DAYS = 7;
/** 국내 시세는 오늘부터 이만큼 전까지 매일 다시 받는다 (data.go.kr은 영업일 하루 늦게 공개, 휴장일 보정) */
export const DOMESTIC_DAILY_PRICE_LOOKBACK_DAYS = 4;
/** 미국 배당은 배당락일이 이만큼 전인 것부터 다시 받는다 (외화 배당을 지급일 환율로 확정하고, 바뀐 지급일을 반영) */
export const US_DIVIDEND_LOOKBACK_DAYS = 60;
/** 미국 배당은 이만큼 뒤(배당락일 기준)까지 받는다 (공시된 지급 예정분 포함) */
export const US_DIVIDEND_FUTURE_YEARS = 1;
/** us-daily-prices-backfill이 받는 햇수 (Massive Basic 한도) */
export const US_DAILY_PRICE_BACKFILL_YEARS = 2;
/** API 요청 기록(RequestLog)과 알림 발송 기록(NotificationLog)은 이만큼(일) 남기고 그 전 행은 지운다 */
export const LOG_RETENTION_DAYS = 90;

/** --run=<이름>으로 한 번 실행할 수 있는 잡 */
export const BATCH_JOB_NAMES = [
  'exchange-rates',
  'domestic-securities',
  'overseas-securities',
  'market-holidays',
  'domestic-dividends',
  'notifications',
  'us-daily-prices',
  'us-dividends-backfill',
  'us-daily-prices-backfill',
  'domestic-daily-prices',
  'expired-tokens',
  'request-log-cleanup',
] as const;
export type BatchJobName = (typeof BATCH_JOB_NAMES)[number];

/**
 * 일배치 잡 (모두 한국 시간).
 * - 16:00 USD/KRW 일별 환율 (Massive)
 * - 17:00 국내 종목 목록 KOSPI·KOSDAQ (Toss) — 새로 상장된 종목 추가
 * - 08:00 해외 종목 목록 NYSE·NASDAQ·AMEX (Toss)
 * - 07:30 앞으로의 휴장일: 국내 24일치 (KIS), 미국 약 1년치 (Massive) — 배당락일 계산과 08:30 알림이 쓴다
 * - 07:45 보유 중이거나 1년 안에 판 국내 종목의 배당·액면분할 (KIS) — 08:30 알림 전에 새 공시를 받는다
 * - 08:30 배당락일·지급 예정·배당 감소 알림 (웹 푸시, 동의한 사용자만)
 * - 14:30 미국 주식 일별 시세 최근 7일 (Massive Daily Market Summary) — 미국 동부 자정이 지나야 전날 데이터가 공개됨.
 *   이어서 미국 현금배당 (Massive Dividends 전 종목, 배당락일 시세 시작일 ~ 1년 후)과 분할 (Massive Splits 전 종목, 최근 2년 + 예정)
 * - us-dividends-backfill: 스케줄 없음. --run으로 미국 배당 2년 전 ~ 1년 후를 한 번 적재
 * - us-daily-prices-backfill: 스케줄 없음. --run으로 미국 시세 최근 2년을 원주가로 다시 적재
 * - 13:30 국내 주식·ETF 일별 시세 오늘−4일 ~ 오늘 (data.go.kr) — 전 영업일 시세가 낮에 공개됨
 * - 00:00 refresh token이 만료된 로그인 세션(Token 행) 삭제 (updatedAt 기준)
 * - 04:00 90일 지난 API 요청 기록(RequestLog 행)과 알림 발송 기록(NotificationLog 행) 삭제
 * 보유하지 않은 국내 종목의 배당은 조회 API에서 가져온다 (국내 시세도 조회 때 KIS로 하루치를 보충).
 * 각 잡은 실패해도 예외를 로그로 남기고 동의한 관리자에게 알린 뒤 프로세스는 계속 돈다(다음 날 다시 실행).
 */
@Injectable()
export class BatchJobs {
  private readonly logger = new Logger(BatchJobs.name);

  constructor(
    private readonly exchangeRateFetcher: ExchangeRateFetcher,
    private readonly securityFetcher: SecurityFetcher,
    private readonly usDailyPriceFetcher: UsDailyPriceFetcher,
    private readonly usDividendFetcher: UsDividendFetcher,
    private readonly domesticDailyPriceFetcher: DomesticDailyPriceFetcher,
    private readonly tokenProvider: TokenProvider,
    private readonly batchHistoryWriter: BatchHistoryWriter,
    private readonly requestLogWriter: RequestLogWriter,
    private readonly usStockSplitFetcher: UsStockSplitFetcher,
    private readonly notificationLogWriter: NotificationLogWriter,
    private readonly dividendNotifier: DividendNotifier,
    private readonly batchFailureNotifier: BatchFailureNotifier,
    private readonly heldDividendRefresher: HeldDividendRefresher,
    private readonly marketHolidayFetcher: MarketHolidayFetcher,
  ) {}

  @Cron('0 16 * * *', {
    name: 'exchange-rates',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importExchangeRates(): Promise<boolean> {
    const to = todayUtc();
    const from = addDays(to, -EXCHANGE_RATE_LOOKBACK_DAYS);
    return this.run('exchange-rates', () =>
      this.exchangeRateFetcher.importFromMassive({ from, to }),
    );
  }

  @Cron('0 17 * * *', {
    name: 'domestic-securities',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importDomesticSecurities(): Promise<boolean> {
    return this.run('domestic-securities', () =>
      this.securityFetcher.importFromToss(DOMESTIC_MARKETS),
    );
  }

  @Cron('0 8 * * *', {
    name: 'overseas-securities',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importOverseasSecurities(): Promise<boolean> {
    return this.run('overseas-securities', () =>
      this.securityFetcher.importFromToss(OVERSEAS_MARKETS),
    );
  }

  /** 배당락일을 새로 계산하는 domestic-dividends 잡보다 먼저 받는다. 실패하면 저장된 휴장일과 주말로 계산한다 */
  @Cron('30 7 * * *', {
    name: 'market-holidays',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importMarketHolidays(): Promise<boolean> {
    return this.run('market-holidays', () =>
      this.marketHolidayFetcher.importAll(),
    );
  }

  /**
   * 조회 API가 불리지 않아도 배당 공시가 저장되게, 보유 종목의 국내 배당·분할을 08:30 알림 전에 받는다.
   * 조회 API가 오늘 이미 받은 종목은 건너뛴다
   */
  @Cron('45 7 * * *', {
    name: 'domestic-dividends',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importDomesticDividends(): Promise<boolean> {
    return this.run('domestic-dividends', () =>
      this.heldDividendRefresher.refreshAll(),
    );
  }

  /**
   * 배당락일 직전 거래일·지급 예정일·배당 감소 공시를 동의한 사용자에게 웹 푸시로 알린다.
   * 국내·미국 장이 열리기 전이라 배당락일 알림을 받고 그날 살 수 있다
   */
  @Cron('30 8 * * *', {
    name: 'notifications',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  sendNotifications(): Promise<boolean> {
    return this.run('notifications', () => this.dividendNotifier.notifyToday());
  }

  /**
   * Massive Basic은 미국 동부 시간 자정이 지나야 그날 데이터를 준다(전에 요청하면 403).
   * 14:30 KST는 미국 동부 00:30(서머타임 01:30)이라, 미국 동부 기준 어제(to)가 방금 끝난 거래일.
   * to부터 7일 전까지 평일마다 하루치 전 종목을 받는다 (이미 확인한 휴장일은 다시 묻지 않는다).
   * 이어서 배당락일이 to의 60일 전부터 to + 1년인 전 종목 현금배당을 받는다 (조회 API는 USD 배당을 원천에서 받지 않음).
   * 마지막으로 전 종목 분할(최근 2년 + 예정)을 받는다. 분할이 실패해도 시세·배당은 저장돼 있고 잡은 FAILED로 남는다.
   */
  @Cron('30 14 * * *', {
    name: 'us-daily-prices',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importUsDailyPrices(): Promise<boolean> {
    const to = addDays(todayIn(US_EASTERN_TIME_ZONE), -1);
    const from = addDays(to, -US_DAILY_PRICE_LOOKBACK_DAYS);
    return this.run('us-daily-prices', async () => {
      const saved = {
        prices: await this.usDailyPriceFetcher.importFromMassive({ from, to, skipHolidays: true }),
        dividends: await this.usDividendFetcher.importFromMassive({
          from: addDays(to, -US_DIVIDEND_LOOKBACK_DAYS),
          to: addYears(to, US_DIVIDEND_FUTURE_YEARS),
        }),
      };
      try {
        const splits = await this.usStockSplitFetcher.importFromMassive();
        return { ...saved, splits };
      } catch (error) {
        throw new Error(
          `미국 분할 수집 실패: ${errorMessage(error)} (시세·배당은 저장됨: ${JSON.stringify(saved)})`,
          { cause: error },
        );
      }
    });
  }

  /**
   * 미국 시세 최근 2년을 원주가로 다시 적재 (스케줄 없음, --run=us-daily-prices-backfill).
   * 예전에는 분할 반영 가격으로 받아, 그동안 분할한 종목의 분할 전 시세가 매수 단가와 기준이 달랐다.
   * 요금제가 주는 가장 오래된 날을 넘지 않도록 미국 동부 오늘 − 2년 다음 날부터 받는다.
   * 저장된 휴장일이 틀려 빠진 날도 채우도록 휴장일을 건너뛰지 않는다
   */
  backfillUsDailyPrices(): Promise<boolean> {
    const today = todayIn(US_EASTERN_TIME_ZONE);
    return this.run('us-daily-prices-backfill', () =>
      this.usDailyPriceFetcher.importFromMassive({
        from: addDays(addYears(today, -US_DAILY_PRICE_BACKFILL_YEARS), 1),
        to: addDays(today, -1),
      }),
    );
  }

  /** 미국 배당 일회 적재 (스케줄 없음, --run=us-dividends-backfill). 오늘 − 2년 ~ 오늘 + 1년 */
  backfillUsDividends(): Promise<boolean> {
    return this.run('us-dividends-backfill', () =>
      this.usDividendFetcher.importFromMassive(),
    );
  }

  /** data.go.kr 국내 주식·ETF 시세를 한국 시간 오늘부터 4일 전까지 다시 받는다 */
  @Cron('30 13 * * *', {
    name: 'domestic-daily-prices',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  importDomesticDailyPrices(): Promise<boolean> {
    const to = todayIn(BATCH_TIME_ZONE);
    const from = addDays(to, -DOMESTIC_DAILY_PRICE_LOOKBACK_DAYS);
    return this.run('domestic-daily-prices', () =>
      this.domesticDailyPriceFetcher.importFromDataGoKr({ from, to }),
    );
  }

  /** 로그아웃 API가 없어 버려진 세션이 쌓이므로 매일 자정에 refresh token이 만료된 행을 지운다 */
  @Cron('0 0 * * *', {
    name: 'expired-tokens',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  deleteExpiredTokens(): Promise<boolean> {
    return this.run('expired-tokens', () =>
      this.tokenProvider.deleteExpiredRefreshTokens(),
    );
  }

  /** 한국 시간 오늘 − 90일 00:00보다 이전에 도착한 요청 기록과 그전에 보낸 알림 기록을 지운다 */
  @Cron('0 4 * * *', {
    name: 'request-log-cleanup',
    timeZone: BATCH_TIME_ZONE,
    waitForCompletion: true,
  })
  cleanUpRequestLogs(): Promise<boolean> {
    const before = parseKstDateTime(
      `${addDays(todayInSeoul(), -LOG_RETENTION_DAYS)}T00:00:00`,
    );
    return this.run('request-log-cleanup', async () => ({
      ...(await this.requestLogWriter.deleteBefore(before)),
      notificationLogs: await this.notificationLogWriter.deleteBefore(before),
    }));
  }

  /** 이름으로 잡 하나를 바로 실행 (main.ts의 --run) */
  runByName(name: BatchJobName): Promise<boolean> {
    switch (name) {
      case 'exchange-rates':
        return this.importExchangeRates();
      case 'domestic-securities':
        return this.importDomesticSecurities();
      case 'overseas-securities':
        return this.importOverseasSecurities();
      case 'market-holidays':
        return this.importMarketHolidays();
      case 'domestic-dividends':
        return this.importDomesticDividends();
      case 'notifications':
        return this.sendNotifications();
      case 'us-daily-prices':
        return this.importUsDailyPrices();
      case 'us-dividends-backfill':
        return this.backfillUsDividends();
      case 'us-daily-prices-backfill':
        return this.backfillUsDailyPrices();
      case 'domestic-daily-prices':
        return this.importDomesticDailyPrices();
      case 'expired-tokens':
        return this.deleteExpiredTokens();
      case 'request-log-cleanup':
        return this.cleanUpRequestLogs();
    }
  }

  /** 시작·결과·소요 시간을 로그와 BatchHistory에 남긴다. 실패는 로그와 관리자 알림만 하고 false */
  private async run(name: BatchJobName, job: () => Promise<unknown>) {
    const startedAt = Date.now();
    this.logger.log(`[${name}] 시작`);
    const history = await this.batchHistoryWriter.start(name);
    try {
      const result = JSON.stringify(await job()) ?? null;
      this.logger.log(`[${name}] 완료 ${Date.now() - startedAt}ms ${result}`);
      await this.batchHistoryWriter.finish(history, BatchStatus.SUCCESS, result);
      return true;
    } catch (error) {
      const message = errorMessage(error);
      this.logger.error(
        `[${name}] 실패 ${Date.now() - startedAt}ms: ${message}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.batchHistoryWriter.finish(history, BatchStatus.FAILED, message);
      await this.batchFailureNotifier.notify(name);
      return false;
    }
  }
}
