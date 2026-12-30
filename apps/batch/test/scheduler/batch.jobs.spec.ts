import { Logger } from '@nestjs/common';
import {
  BatchStatus,
  DOMESTIC_MARKETS,
  type DomesticDailyPriceFetcher,
  OVERSEAS_MARKETS,
  type BatchHistoryWriter,
  type ExchangeRateFetcher,
  type MarketHolidayFetcher,
  type NotificationLogWriter,
  type RequestLogWriter,
  type SecurityFetcher,
  type TokenProvider,
  type UsDailyPriceFetcher,
  type UsDividendFetcher,
  type UsStockSplitFetcher,
  addDays,
} from '@app/common';
import type { BatchFailureNotifier } from '../../src/notification/batch-failure.notifier.js';
import type { DividendNotifier } from '../../src/notification/dividend.notifier.js';
import type { HeldDividendRefresher } from '../../src/security/held-dividend.refresher.js';
import { BATCH_TIME_ZONE, BatchJobs } from '../../src/scheduler/batch.jobs.js';

/** @Cron이 남기는 메타데이터 (@nestjs/schedule 내부 키) */
const cronOf = (method: keyof BatchJobs) => {
  const target = BatchJobs.prototype[method];
  const keys = Reflect.getMetadataKeys(target) as string[];
  const options = keys
    .map((key) => Reflect.getMetadata(key, target) as unknown)
    .find(
      (value): value is { cronTime: string; timeZone: string; name: string } =>
        typeof value === 'object' && value !== null && 'cronTime' in value,
    );
  return options;
};

describe('BatchJobs', () => {
  const importFromMassive = vi.fn();
  const importFromToss = vi.fn();
  const importUsFromMassive = vi.fn();
  const importUsDividends = vi.fn();
  const importUsSplits = vi.fn();
  const importFromDataGoKr = vi.fn();
  const deleteExpiredRefreshTokens = vi.fn();
  const deleteBefore = vi.fn();
  const deleteNotificationLogsBefore = vi.fn();
  const notifyToday = vi.fn();
  const notifyFailure = vi.fn();
  const refreshAll = vi.fn();
  const importHolidays = vi.fn();
  const start = vi.fn();
  const finish = vi.fn();
  const HISTORY = { id: 1, name: 'job' };
  let jobs: BatchJobs;
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    jobs = new BatchJobs(
      { importFromMassive } as unknown as ExchangeRateFetcher,
      { importFromToss } as unknown as SecurityFetcher,
      {
        importFromMassive: importUsFromMassive,
      } as unknown as UsDailyPriceFetcher,
      {
        importFromMassive: importUsDividends,
      } as unknown as UsDividendFetcher,
      { importFromDataGoKr } as unknown as DomesticDailyPriceFetcher,
      { deleteExpiredRefreshTokens } as unknown as TokenProvider,
      { start, finish } as unknown as BatchHistoryWriter,
      { deleteBefore } as unknown as RequestLogWriter,
      { importFromMassive: importUsSplits } as unknown as UsStockSplitFetcher,
      {
        deleteBefore: deleteNotificationLogsBefore,
      } as unknown as NotificationLogWriter,
      { notifyToday } as unknown as DividendNotifier,
      { notify: notifyFailure } as unknown as BatchFailureNotifier,
      { refreshAll } as unknown as HeldDividendRefresher,
      { importAll: importHolidays } as unknown as MarketHolidayFetcher,
    );
    start.mockResolvedValue(HISTORY);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('잡마다 한국 시간 일정이 붙어 있다 (환율 16시, 국내 17시, 해외 8시, 미국 시세 14시 30분, 국내 시세 13시 30분)', () => {
    expect(cronOf('importExchangeRates')).toMatchObject({
      cronTime: '0 16 * * *',
      timeZone: BATCH_TIME_ZONE,
      name: 'exchange-rates',
    });
    expect(cronOf('importDomesticSecurities')).toMatchObject({
      cronTime: '0 17 * * *',
      timeZone: 'Asia/Seoul',
    });
    expect(cronOf('importOverseasSecurities')).toMatchObject({
      cronTime: '0 8 * * *',
      timeZone: 'Asia/Seoul',
    });
    expect(cronOf('importUsDailyPrices')).toMatchObject({
      cronTime: '30 14 * * *',
      timeZone: 'Asia/Seoul',
      name: 'us-daily-prices',
    });
    expect(cronOf('importDomesticDailyPrices')).toMatchObject({
      cronTime: '30 13 * * *',
      timeZone: 'Asia/Seoul',
      name: 'domestic-daily-prices',
    });
    expect(cronOf('deleteExpiredTokens')).toMatchObject({
      cronTime: '0 0 * * *',
      timeZone: 'Asia/Seoul',
      name: 'expired-tokens',
    });
  });

  it('자정 잡은 만료된 refresh token 행을 삭제한다 (--run=expired-tokens로도 실행)', async () => {
    deleteExpiredRefreshTokens.mockResolvedValue({ deleted: 3 });

    await expect(jobs.deleteExpiredTokens()).resolves.toBe(true);
    await expect(jobs.runByName('expired-tokens')).resolves.toBe(true);
    expect(deleteExpiredRefreshTokens).toHaveBeenCalledTimes(2);
  });

  it('04시 잡은 한국 시간 오늘 − 90일 00:00 이전에 도착한 요청 기록과 그전에 보낸 알림 기록만 지운다 (--run=request-log-cleanup로도 실행)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T19:00:00Z')); // 한국 12-19 04:00
    deleteBefore.mockResolvedValue({ deleted: 120 });
    deleteNotificationLogsBefore.mockResolvedValue({ deleted: 5 });

    await expect(jobs.cleanUpRequestLogs()).resolves.toBe(true);
    await expect(jobs.runByName('request-log-cleanup')).resolves.toBe(true);

    expect(cronOf('cleanUpRequestLogs')).toMatchObject({
      cronTime: '0 4 * * *',
      timeZone: 'Asia/Seoul',
      name: 'request-log-cleanup',
    });
    // 12-19 − 90일 = 09-20 00:00 KST = 09-19 15:00 UTC
    expect(deleteBefore.mock.calls).toEqual([
      [new Date('2026-09-19T15:00:00Z')],
      [new Date('2026-09-19T15:00:00Z')],
    ]);
    expect(deleteNotificationLogsBefore.mock.calls).toEqual(
      deleteBefore.mock.calls,
    );
    expect(start).toHaveBeenCalledWith('request-log-cleanup');
    expect(finish).toHaveBeenCalledWith(
      HISTORY,
      BatchStatus.SUCCESS,
      '{"deleted":120,"notificationLogs":{"deleted":5}}',
    );
  });

  it('08:30 잡은 배당 알림을 보내고 결과를 남긴다. 키가 없어 건너뛰어도 SUCCESS (--run=notifications로도 실행)', async () => {
    notifyToday.mockResolvedValue({ skipped: true });

    await expect(jobs.sendNotifications()).resolves.toBe(true);
    await expect(jobs.runByName('notifications')).resolves.toBe(true);
    expect(cronOf('sendNotifications')).toMatchObject({
      cronTime: '30 8 * * *',
      timeZone: 'Asia/Seoul',
      name: 'notifications',
    });
    expect(finish).toHaveBeenLastCalledWith(
      HISTORY,
      BatchStatus.SUCCESS,
      '{"skipped":true}',
    );
    expect(notifyFailure).not.toHaveBeenCalled();
  });

  it('07:30 잡은 배당 수집보다 먼저 휴장일을 받는다 (--run=market-holidays로도 실행)', async () => {
    importHolidays.mockResolvedValue({ KR: { to: '2027-01-21', saved: 2 } });

    await expect(jobs.importMarketHolidays()).resolves.toBe(true);
    await expect(jobs.runByName('market-holidays')).resolves.toBe(true);
    expect(cronOf('importMarketHolidays')).toMatchObject({
      cronTime: '30 7 * * *',
      timeZone: 'Asia/Seoul',
      name: 'market-holidays',
    });
    expect(refreshAll).not.toHaveBeenCalled();
  });

  it('07:45 잡은 08:30 알림보다 먼저 보유 종목의 국내 배당을 받는다 (--run=domestic-dividends로도 실행)', async () => {
    refreshAll.mockResolvedValue({ securities: 8 });

    await expect(jobs.importDomesticDividends()).resolves.toBe(true);
    await expect(jobs.runByName('domestic-dividends')).resolves.toBe(true);
    expect(cronOf('importDomesticDividends')).toMatchObject({
      cronTime: '45 7 * * *',
      timeZone: 'Asia/Seoul',
      name: 'domestic-dividends',
    });
    expect(finish).toHaveBeenLastCalledWith(
      HISTORY,
      BatchStatus.SUCCESS,
      '{"securities":8}',
    );
  });

  it('환율은 오늘(UTC)까지 최근 7일을 가져온다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-13T07:00:00Z')); // 한국 16:00
    importFromMassive.mockResolvedValue({ total: 5 });

    await expect(jobs.importExchangeRates()).resolves.toBe(true);
    expect(importFromMassive).toHaveBeenCalledWith({
      from: '2026-11-06',
      to: '2026-11-13',
    });
  });

  it.each([
    // 한국 11-13 14:30 = 미국 동부 11-13 00:30
    ['서머타임 아님', '2026-11-13T05:30:00Z', '2026-11-05', '2026-11-12'],
    // 한국 07-14 14:30 = 미국 동부 07-14 01:30
    ['서머타임', '2026-07-14T05:30:00Z', '2026-07-06', '2026-07-13'],
  ])('미국 시세는 미국 동부 기준 어제(방금 끝난 거래일)까지 최근 7일을, 배당은 같은 시작일부터 1년 뒤까지 가져온다 (%s)', async (_, now, from, to) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    importUsFromMassive.mockResolvedValue({ saved: 52_000 });
    importUsDividends.mockResolvedValue({ saved: 300 });
    importUsSplits.mockResolvedValue({ saved: 12 });

    await expect(jobs.importUsDailyPrices()).resolves.toBe(true);
    expect(importUsFromMassive).toHaveBeenCalledWith({ from, to, skipHolidays: true });
    expect(importUsDividends).toHaveBeenCalledWith({
      from: addDays(to, -60),
      to: `${Number(to.slice(0, 4)) + 1}${to.slice(4)}`,
    });
    expect(importUsFromMassive.mock.invocationCallOrder[0]).toBeLessThan(
      importUsDividends.mock.invocationCallOrder[0],
    );
    expect(importFromMassive).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(
      HISTORY,
      BatchStatus.SUCCESS,
      '{"prices":{"saved":52000},"dividends":{"saved":300},"splits":{"saved":12}}',
    );
  });

  it('분할 수집만 실패하면 시세·배당 결과를 남기고 FAILED로 기록한다', async () => {
    importUsFromMassive.mockResolvedValue({ saved: 52_000 });
    importUsDividends.mockResolvedValue({ saved: 300 });
    importUsSplits.mockRejectedValue(new Error('Massive 분할 조회 실패: 500'));

    await expect(jobs.importUsDailyPrices()).resolves.toBe(false);
    expect(finish).toHaveBeenCalledWith(
      HISTORY,
      BatchStatus.FAILED,
      '미국 분할 수집 실패: Massive 분할 조회 실패: 500 (시세·배당은 저장됨: {"prices":{"saved":52000},"dividends":{"saved":300}})',
    );
  });

  it('us-daily-prices-backfill은 스케줄 없이 --run으로만, 미국 동부 기준 2년 전 다음 날부터 어제까지 시세만 받는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-17T04:30:00Z')); // 미국 동부 11-16 23:30
    importUsFromMassive.mockResolvedValue({ saved: 5_000_000 });

    await expect(jobs.runByName('us-daily-prices-backfill')).resolves.toBe(true);
    expect(importUsFromMassive).toHaveBeenCalledWith({
      from: '2024-11-17',
      to: '2026-11-15',
    });
    expect(importUsDividends).not.toHaveBeenCalled();
    expect(importUsSplits).not.toHaveBeenCalled();
    expect(cronOf('backfillUsDailyPrices')).toBeUndefined();
  });

  it('us-dividends-backfill은 스케줄 없이 --run으로만, 기본 범위(2년 전 ~ 1년 후)로 미국 배당을 적재한다', async () => {
    importUsDividends.mockResolvedValue({ saved: 9_000 });

    await expect(jobs.runByName('us-dividends-backfill')).resolves.toBe(true);
    expect(importUsDividends).toHaveBeenCalledWith();
    expect(importUsFromMassive).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledWith('us-dividends-backfill');
    expect(cronOf('backfillUsDividends')).toBeUndefined();
  });

  it('국내 시세는 한국 시간 오늘부터 4일 전까지 가져온다 (--run=domestic-daily-prices로도 실행)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-17T04:30:00Z')); // 한국 13:30
    importFromDataGoKr.mockResolvedValue({ saved: 12_000 });

    await expect(jobs.importDomesticDailyPrices()).resolves.toBe(true);
    await expect(jobs.runByName('domestic-daily-prices')).resolves.toBe(true);
    expect(importFromDataGoKr.mock.calls).toEqual([
      [{ from: '2026-11-13', to: '2026-11-17' }],
      [{ from: '2026-11-13', to: '2026-11-17' }],
    ]);
    expect(start).toHaveBeenCalledWith('domestic-daily-prices');
  });

  it('국내·해외 종목은 각자 시장만 가져온다', async () => {
    importFromToss.mockResolvedValue({ total: 1, markets: {} });

    await jobs.importDomesticSecurities();
    await jobs.importOverseasSecurities();

    expect(importFromToss.mock.calls).toEqual([
      [DOMESTIC_MARKETS],
      [OVERSEAS_MARKETS],
    ]);
  });

  it('실패해도 예외를 던지지 않고 로그를 남긴 뒤 false', async () => {
    importFromToss.mockRejectedValue(
      new Error('Toss 종목 목록(KOSPI) 실패: 403'),
    );

    await expect(jobs.importDomesticSecurities()).resolves.toBe(false);
    expect(errorLog).toHaveBeenCalledWith(
      expect.stringContaining('[domestic-securities] 실패'),
      expect.any(String),
    );
  });

  it('성공하면 잡 이름으로 이력을 시작하고 결과 JSON과 함께 SUCCESS로 끝낸다', async () => {
    deleteExpiredRefreshTokens.mockResolvedValue({ deleted: 3 });

    await jobs.deleteExpiredTokens();

    expect(start).toHaveBeenCalledWith('expired-tokens');
    expect(finish).toHaveBeenCalledWith(
      HISTORY,
      BatchStatus.SUCCESS,
      '{"deleted":3}',
    );
  });

  it('실패하면 이력을 남긴 뒤 잡 이름만 관리자 알림에 넘긴다 (notifications 잡도 한 번만)', async () => {
    notifyToday.mockRejectedValue(new Error('내부 정보'));

    await expect(jobs.sendNotifications()).resolves.toBe(false);
    expect(notifyFailure.mock.calls).toEqual([['notifications']]);
    expect(finish.mock.invocationCallOrder[0]).toBeLessThan(
      notifyFailure.mock.invocationCallOrder[0],
    );
  });

  it('실패하면 에러 메시지와 함께 FAILED로 끝낸다', async () => {
    importFromToss.mockRejectedValue(new Error('403'));

    await jobs.importOverseasSecurities();

    expect(start).toHaveBeenCalledWith('overseas-securities');
    expect(finish).toHaveBeenCalledWith(HISTORY, BatchStatus.FAILED, '403');
  });

  it('잡 결과가 undefined면 result는 null', async () => {
    deleteExpiredRefreshTokens.mockResolvedValue(undefined);

    await expect(jobs.deleteExpiredTokens()).resolves.toBe(true);
    expect(finish).toHaveBeenCalledWith(HISTORY, BatchStatus.SUCCESS, null);
  });

  it('runByName은 이름에 맞는 잡을 실행한다', async () => {
    importFromToss.mockResolvedValue({ total: 0, markets: {} });

    await jobs.runByName('overseas-securities');

    expect(importFromToss).toHaveBeenCalledWith(OVERSEAS_MARKETS);
    expect(importFromMassive).not.toHaveBeenCalled();
  });
});
