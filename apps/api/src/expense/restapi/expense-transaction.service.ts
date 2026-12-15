import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, type FindOperator, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import {
  ExpenseSource,
  ExpenseTransaction,
  formatKstDateTime,
  insertInChunks,
  lastDayOfMonth,
  parseKstDateTime,
  toKrw,
} from '@app/common';
import type { AuthUser } from '../../auth/restapi/jwt.strategy.js';
import { fillItems, summarizeMonths } from '../expense-summary.js';
import type {
  ExpenseSummaryResponse,
  ExpenseTransactionDto,
  ImportExpenseTransactionsResponse,
} from './dto/expense-transaction.dto.js';
import type {
  ExpenseSummaryQuery,
  ExpenseTransactionIdParam,
  ExpenseTransactionListQuery,
  ImportExpenseTransactionsRequest,
  UpdateExpenseTransactionRequest,
} from './dto/expense-transaction.schema.js';

@Injectable()
export class ExpenseTransactionService {
  constructor(
    @InjectRepository(ExpenseTransaction)
    private readonly transactionRepository: Repository<ExpenseTransaction>,
  ) {}

  /**
   * 사용자의 from~to(양 끝 포함, KST 날짜) 거래를 지우고 받은 거래를 넣는다 (한 트랜잭션).
   * 같은 기간을 다시 올려도 중복이 생기지 않고, 기간 밖 거래는 그대로 둔다
   */
  @Transactional()
  async importTransactions(
    authUser: AuthUser,
    input: ImportExpenseTransactionsRequest,
  ): Promise<ImportExpenseTransactionsResponse> {
    const deleted = await this.transactionRepository.delete({
      userId: authUser.id,
      occurredAt: kstDayRange(input.from, input.to),
    });
    await insertInChunks(
      this.transactionRepository,
      input.transactions.map((transaction) => ({
        userId: authUser.id,
        occurredAt: parseKstDateTime(transaction.occurredAt),
        category: transaction.category,
        subcategory: transaction.subcategory,
        content: transaction.content,
        amount: transaction.amount,
        paymentMethod: transaction.paymentMethod,
        kind: transaction.kind,
        source: ExpenseSource.BANKSALAD,
      })),
    );
    return {
      deletedCount: deleted.affected ?? 0,
      insertedCount: input.transactions.length,
    };
  }

  /** year(와 month)의 거래 목록, kind가 있으면 그 종류만. 거래 일시 내림차순 */
  async list(
    authUser: AuthUser,
    query: ExpenseTransactionListQuery,
  ): Promise<ExpenseTransactionDto[]> {
    const rows = await this.transactionRepository.find({
      where: {
        userId: authUser.id,
        occurredAt: periodRange(query.year, query.month),
        ...(query.kind ? { kind: query.kind } : {}),
      },
      order: { occurredAt: 'DESC', id: 'DESC' },
    });
    return rows.map(toDto);
  }

  /** 본인 거래의 종류를 바꾼다. 없거나 남의 거래면 404 */
  async updateKind(
    authUser: AuthUser,
    param: ExpenseTransactionIdParam,
    input: UpdateExpenseTransactionRequest,
  ): Promise<ExpenseTransactionDto> {
    const where = { id: param.id, userId: authUser.id };
    const row = await this.transactionRepository.findOneBy(where);
    if (!row) {
      throw new NotFoundException('지출 거래를 찾을 수 없습니다.');
    }
    await this.transactionRepository.update(where, { kind: input.kind });
    row.kind = input.kind;
    return toDto(row);
  }

  /** 본인 거래 한 건을 지운다. 없거나 남의 거래면 404 */
  async remove(
    authUser: AuthUser,
    param: ExpenseTransactionIdParam,
  ): Promise<void> {
    const deleted = await this.transactionRepository.delete({
      id: param.id,
      userId: authUser.id,
    });
    if (!deleted.affected) {
      throw new NotFoundException('지출 거래를 찾을 수 없습니다.');
    }
  }

  /** 그 연도의 월별·종류별 합계와 세금 적립 월 지출 채우기 항목 (월평균 = 연 합계 ÷ 거래가 있는 달 수) */
  async summary(
    authUser: AuthUser,
    query: ExpenseSummaryQuery,
  ): Promise<ExpenseSummaryResponse> {
    const rows = (
      await this.transactionRepository.find({
        where: { userId: authUser.id, occurredAt: periodRange(query.year) },
      })
    ).map((row) => ({
      occurredAt: formatKstDateTime(row.occurredAt),
      category: row.category,
      subcategory: row.subcategory,
      amount: row.amount,
      kind: row.kind,
    }));
    const months = summarizeMonths(rows);
    return {
      year: query.year,
      monthCount: months.length,
      months,
      fillItems: fillItems(rows, months.length),
    };
  }
}

/** KST 날짜 from~to(양 끝 포함, 'YYYY-MM-DD')의 occurredAt 조건 */
const kstDayRange = (from: string, to: string): FindOperator<Date> =>
  Between(
    parseKstDateTime(`${from}T00:00:00`),
    parseKstDateTime(`${to}T23:59:59`),
  );

/** 그 연도 전체, month가 있으면 그 달의 occurredAt 조건 */
const periodRange = (year: number, month?: number): FindOperator<Date> => {
  if (month === undefined) {
    return kstDayRange(`${year}-01-01`, `${year}-12-31`);
  }
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  return kstDayRange(first, lastDayOfMonth(first));
};

const toDto = (row: ExpenseTransaction): ExpenseTransactionDto => ({
  id: row.id,
  occurredAt: formatKstDateTime(row.occurredAt),
  category: row.category,
  subcategory: row.subcategory,
  content: row.content,
  amount: toKrw(row.amount),
  paymentMethod: row.paymentMethod,
  kind: row.kind,
});
