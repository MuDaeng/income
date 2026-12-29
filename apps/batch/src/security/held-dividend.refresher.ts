import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  Currency,
  DomesticDividendRefresher,
  errorMessage,
  groupBy,
  needsRefresh,
  PurchaseDateBalance,
  SearchType,
  Security,
  sleep,
  todayInSeoul,
} from '@app/common';

/** KIS 초당 호출 한도에 걸리지 않게 종목 사이에 쉬는 시간 */
export const SECURITY_INTERVAL_MS = 200;

const KINDS = [
  { type: SearchType.INCOME, key: 'dividends', name: '배당' },
  { type: SearchType.SPLIT, key: 'splits', name: '분할' },
] as const;

/** 종목 수. skipped는 조회 API가 오늘 이미 받은 종목 */
export type RefreshCounts = { updated: number; skipped: number; failed: number };

export type HeldDividendResult = {
  securities: number;
  dividends: RefreshCounts;
  splits: RefreshCounts;
};

/** 사용자들이 보유한 국내 종목의 배당·분할을 KIS에서 받는다 (domestic-dividends 잡) */
@Injectable()
export class HeldDividendRefresher {
  private readonly logger = new Logger(HeldDividendRefresher.name);

  constructor(
    @InjectRepository(PurchaseDateBalance)
    private readonly purchaseRepository: Repository<PurchaseDateBalance>,
    @InjectRepository(Security)
    private readonly securityRepository: Repository<Security>,
    private readonly domesticDividendRefresher: DomesticDividendRefresher,
  ) {}

  /**
   * 대상은 조회 API의 배당 갱신과 같다(needsRefresh): 보유 중이거나 1년 안에 판 KRW 종목.
   * 판 종목도 배당락일에 보유했으면 지급일 알림을 받아야 하고, 지급일은 매도 뒤에 정해지거나 바뀐다.
   * 한 종목씩 차례로 받고 실패해도 끝까지 간다. 배당이나 분할이 시도한 종목 모두에서 실패하면 마지막에 던진다
   */
  async refreshAll(): Promise<HeldDividendResult> {
    const securities = await this.findTargets();
    const result: HeldDividendResult = {
      securities: securities.length,
      dividends: { updated: 0, skipped: 0, failed: 0 },
      splits: { updated: 0, skipped: 0, failed: 0 },
    };
    const lastError: Partial<Record<(typeof KINDS)[number]['key'], string>> = {};
    for (const security of securities) {
      const outcome = await this.refresh(security);
      for (const { type, key } of KINDS) {
        const kind = outcome[type];
        if (kind.status === 'FAILED') {
          result[key].failed += 1;
          lastError[key] = kind.message;
        } else {
          result[key][kind.status === 'UPDATED' ? 'updated' : 'skipped'] += 1;
        }
      }
      if (KINDS.some(({ type }) => outcome[type].status !== 'SKIPPED')) {
        await sleep(SECURITY_INTERVAL_MS);
      }
    }

    const broken = KINDS.filter(
      ({ key }) => result[key].failed > 0 && result[key].updated === 0,
    );
    if (broken.length > 0) {
      throw new Error(
        `국내 ${broken.map(({ key, name }) => `${name} 수집이 모두 실패: ${lastError[key]}`).join(', ')} (${JSON.stringify(result)})`,
      );
    }
    return result;
  }

  private async findTargets(): Promise<Security[]> {
    const purchases = groupBy(
      await this.purchaseRepository.find({
        select: {
          userId: true,
          accountId: true,
          securityId: true,
          purchaseDate: true,
          sequence: true,
          saleDate: true,
        },
      }),
      ({ securityId }) => securityId,
    );
    const today = todayInSeoul();
    const ids = [...purchases]
      .filter(([, rows]) => needsRefresh(rows, today))
      .map(([id]) => id);
    return ids.length > 0
      ? this.securityRepository.find({
          where: { id: In(ids), currency: Currency.KRW },
          order: { id: 'ASC' },
        })
      : [];
  }

  /** 조회 기록을 읽거나 남기다 난 DB 오류도 그 종목의 실패로만 센다 */
  private async refresh(security: Security) {
    try {
      return await this.domesticDividendRefresher.refresh(security);
    } catch (error) {
      const failed = { status: 'FAILED', message: errorMessage(error) } as const;
      this.logger.error(
        `배당·분할 갱신 오류 ${security.symbol}(${security.id}): ${failed.message}`,
      );
      return { [SearchType.INCOME]: failed, [SearchType.SPLIT]: failed };
    }
  }
}
