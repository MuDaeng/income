import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { In, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { groupBy } from '../base/collection.js';
import { forEachChunk, DB_WRITE_CHUNK } from '../base/in-chunks.js';
import { daysBetween } from '../base/iso-date.js';
import { upsertInChunks } from '../base/upsert-in-chunks.js';
import { Dividend } from './dividend.entity.js';

/** 원천에서 받은 배당 한 건. paymentDate null = 지급일이 아직 정해지지 않음 */
export type CollectedDividend = Pick<
  Dividend,
  'id' | 'noticeDate' | 'exDividendDate' | 'amount' | 'type'
> &
  Partial<Pick<Dividend, 'special'>> & {
    paymentDate: string | null;
    /** 종목·지급일·종류·기준일이 모두 같은 배당이 여럿일 때의 순번 (1부터, 생략하면 1) */
    sequence?: number;
  };

type DividendRow = CollectedDividend & { paymentDate: string; sequence: number };

/** Dividend의 PK */
const DIVIDEND_KEY = ['id', 'paymentDate', 'type', 'noticeDate', 'sequence'] as const;
type DividendKey = Pick<Dividend, (typeof DIVIDEND_KEY)[number]>;

/** 원천에 물은 기간 [from, to]와 그 기간이 가리키는 컬럼 (KIS는 기준일, Massive는 배당락일) */
export interface CollectedPeriod {
  column: 'noticeDate' | 'exDividendDate';
  from: string;
  to: string;
}

/** 외부 API에서 받은 배당 저장 (DividendFetcher, UsDividendFetcher) */
@Injectable()
export class DividendWriter {
  private readonly logger = new Logger(DividendWriter.name);

  constructor(
    @InjectRepository(Dividend)
    private readonly dividendRepository: Repository<Dividend>,
  ) {}

  /**
   * 받은 배당을 PK로 upsert하고 저장한 행 수를 돌려준다. 지급일이 없으면 PK를 만들 수 없어 저장하지 않는다.
   *
   * 원천이 지급일이나 기준일을 바꾸면 옛 날짜의 행이 남아 합계와 알림이 두 번 잡히므로, 옛 행은 새 날짜로 옮긴다.
   * createdAt이 유지되어 새 공시(DIVIDEND_CUT)로 보이지 않는다. 옮길 자리가 없으면(이미 저장돼 있거나 원천이 거둬들임) 옛 행을 지운다.
   * 서비스가 아니라 api·batch의 갱신 클래스가 부르므로 트랜잭션을 여기서 연다
   */
  @Transactional()
  async saveCollected(
    collected: CollectedDividend[],
    period: CollectedPeriod,
  ): Promise<number> {
    const rows = collected.flatMap(({ paymentDate, sequence = 1, ...row }) =>
      paymentDate === null ? [] : [{ ...row, paymentDate, sequence }],
    );
    if (rows.length === 0) {
      return 0;
    }
    const stored = await this.findStored([...new Set(rows.map(({ id }) => id))]);
    for (const { from, to } of findMoved(collected, rows, stored, period)) {
      const key = keyOf(from);
      if (to) {
        await this.dividendRepository.update(key, keyOf(to));
      } else {
        await this.dividendRepository.delete(key);
      }
      this.logger.log(
        `배당 변경 ${from.id}: ${describe(from)} → ${to ? describe(to) : '삭제'}`,
      );
    }
    await upsertInChunks(this.dividendRepository, rows, [...DIVIDEND_KEY]);
    return rows.length;
  }

  /** 먼저 저장한 순. 옮길 자리에 다른 배당이 있는지도 봐야 해서 기간 밖 행까지 읽는다 */
  private async findStored(ids: string[]): Promise<Dividend[]> {
    const stored: Dividend[] = [];
    await forEachChunk(ids, DB_WRITE_CHUNK, async (chunk) => {
      stored.push(
        ...(await this.dividendRepository.find({
          where: { id: In(chunk) },
          order: { createdAt: 'ASC', paymentDate: 'ASC', sequence: 'ASC' },
        })),
      );
    });
    return stored;
  }
}

/** 원천에서 날짜가 바뀐 저장 행. to null = 옮길 자리가 없음 */
type MovedDividend = { from: Dividend; to: DividendRow | null };

/**
 * 응답에 없는 저장 행이 응답의 어느 배당인지 찾는다. 배당락일은 휴장일이 반영되면 바뀌므로 보지 않는다.
 * 1. 종목·종류·기준일이 같은 배당이 응답에 있으면 지급일이 바뀐 것이다
 * 2. 그 기준일이 응답에 없고 종목·종류·지급일이 같은 새 배당이 있으면 기준일이 고쳐진 것이다
 * 다음은 건드리지 않는다.
 * - 물은 기간 밖의 행 (응답에 없는 것이 당연하다)
 * - 같은 기준일에 지급일 미정인 배당이 응답에 있는 행 (한 기준일에 여러 번 지급하면 어느 쪽이 미정인지 알 수 없다)
 */
const findMoved = (
  collected: CollectedDividend[],
  rows: DividendRow[],
  stored: Dividend[],
  { column, from, to }: CollectedPeriod,
): MovedDividend[] => {
  const received = new Set(rows.map(keyText));
  const taken = new Set(stored.map(keyText));
  const take = (row: Dividend, candidates: DividendRow[]) => {
    const target = closestOf(
      row,
      candidates.filter((candidate) => !taken.has(keyText(candidate))),
    );
    if (target) {
      taken.add(keyText(target));
    }
    return target;
  };
  const missing = stored.filter((row) => {
    const date = row[column];
    return (
      !received.has(keyText(row)) && date !== null && date >= from && date <= to
    );
  });
  const collectedByRecord = groupBy(collected, recordOf);
  const rowsByRecord = groupBy(rows, recordOf);
  const rowsByPayment = groupBy(rows, paymentOf);

  const paymentMoved = missing.flatMap((row) => {
    const same = collectedByRecord.get(recordOf(row)) ?? [];
    if (same.length === 0 || same.some(({ paymentDate }) => paymentDate === null)) {
      return [];
    }
    return [{ from: row, to: take(row, rowsByRecord.get(recordOf(row))!) ?? null }];
  });
  const recordMoved = missing.flatMap((row) => {
    if (collectedByRecord.has(recordOf(row))) {
      return [];
    }
    const target = take(row, rowsByPayment.get(paymentOf(row)) ?? []);
    return target ? [{ from: row, to: target }] : [];
  });
  return [...paymentMoved, ...recordMoved];
};

/** 옮길 자리: 금액이 같은 것 먼저, 그다음 지급일·기준일이 가까운 것 */
const closestOf = (
  row: Dividend,
  candidates: DividendRow[],
): DividendRow | undefined => {
  const changed = ({ amount }: DividendRow) =>
    new Decimal(amount).eq(row.amount) ? 0 : 1;
  const distance = ({ paymentDate, noticeDate }: DividendRow) =>
    Math.abs(daysBetween(paymentDate, row.paymentDate)) +
    Math.abs(daysBetween(noticeDate, row.noticeDate));
  return candidates.toSorted(
    (a, b) => changed(a) - changed(b) || distance(a) - distance(b),
  )[0];
};

const keyOf = ({
  id,
  paymentDate,
  type,
  noticeDate,
  sequence,
}: DividendKey): DividendKey => ({ id, paymentDate, type, noticeDate, sequence });

const keyText = (row: DividendKey): string =>
  DIVIDEND_KEY.map((column) => row[column]).join('|');

const recordOf = ({
  id,
  type,
  noticeDate,
}: Pick<Dividend, 'id' | 'type' | 'noticeDate'>): string =>
  `${id}|${type}|${noticeDate}`;

const paymentOf = ({
  id,
  type,
  paymentDate,
}: Pick<Dividend, 'id' | 'type' | 'paymentDate'>): string =>
  `${id}|${type}|${paymentDate}`;

const describe = ({ noticeDate, paymentDate, sequence }: DividendKey): string =>
  `기준일 ${noticeDate} 지급일 ${paymentDate} (${sequence})`;
