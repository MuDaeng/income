import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Currency, PurchaseDateBalance, UserBalance } from '@app/common';
import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { IsNull } from 'typeorm';
import { purchaseCost } from '../../src/balance/purchase-basis.js';
import { PurchaseWriter } from '../../src/balance/purchase.writer.js';
import { splitOf } from '../security/stock-split-providers.js';

describe('PurchaseWriter', () => {
  const purchaseDateBalanceRepository = {
    delete: vi.fn(),
    update: vi.fn(),
    existsBy: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    save: vi.fn(),
    create: vi.fn(),
  };
  const userBalanceRepository = {
    delete: vi.fn(),
    existsBy: vi.fn(),
    save: vi.fn(),
    create: vi.fn(),
  };
  let writer: PurchaseWriter;

  beforeEach(async () => {
    vi.resetAllMocks();
    userBalanceRepository.create.mockImplementation((value: object) => value);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PurchaseWriter,
        {
          provide: getRepositoryToken(PurchaseDateBalance),
          useValue: purchaseDateBalanceRepository,
        },
        {
          provide: getRepositoryToken(UserBalance),
          useValue: userBalanceRepository,
        },
      ],
    }).compile();
    writer = moduleRef.get(PurchaseWriter);
  });

  describe('removeByAccount', () => {
    it('그 계좌의 매수분과 보유 종목을 모두 지우고 지운 행 수를 돌려준다', async () => {
      purchaseDateBalanceRepository.delete.mockResolvedValue({ affected: 3 });

      expect(await writer.removeByAccount(1, 2)).toBe(3);
      expect(purchaseDateBalanceRepository.delete).toHaveBeenCalledWith({
        userId: 1,
        accountId: 2,
      });
      expect(userBalanceRepository.delete).toHaveBeenCalledWith({
        userId: 1,
        accountId: 2,
      });
    });
  });

  describe('moveAccount', () => {
    const purchase = () =>
      ({
        userId: 1,
        accountId: 1,
        securityId: 'A',
        purchaseDate: '2026-11-01',
        sequence: 2,
      }) as PurchaseDateBalance;

    it('옮길 계좌의 UserBalance를 만들고 PK의 accountId를 update로 바꾼 뒤, 빈 원래 UserBalance를 지운다', async () => {
      userBalanceRepository.existsBy.mockResolvedValue(false);
      purchaseDateBalanceRepository.existsBy.mockResolvedValue(false);

      const moved = await writer.moveAccount(purchase(), 3);

      expect(moved.accountId).toBe(3);
      expect(userBalanceRepository.save).toHaveBeenCalledWith({
        userId: 1,
        accountId: 3,
        securityId: 'A',
      });
      expect(purchaseDateBalanceRepository.update).toHaveBeenCalledWith(
        {
          userId: 1,
          accountId: 1,
          securityId: 'A',
          purchaseDate: '2026-11-01',
          sequence: 2,
        },
        { accountId: 3 },
      );
      expect(userBalanceRepository.delete).toHaveBeenCalledWith({
        userId: 1,
        accountId: 1,
        securityId: 'A',
      });
    });

    it('원래 계좌에 매수분이 남으면 원래 UserBalance는 두고, 옮길 계좌에 이미 있으면 만들지 않는다', async () => {
      userBalanceRepository.existsBy.mockResolvedValue(true);
      purchaseDateBalanceRepository.existsBy.mockResolvedValue(true);

      await writer.moveAccount(purchase(), 3);

      expect(userBalanceRepository.save).not.toHaveBeenCalled();
      expect(userBalanceRepository.delete).not.toHaveBeenCalled();
    });

    it('같은 계좌면 아무것도 하지 않는다', async () => {
      await writer.moveAccount(purchase(), 1);

      expect(purchaseDateBalanceRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('분할이 낀 매도', () => {
    const lot = (values: Partial<PurchaseDateBalance> = {}) =>
      ({
        userId: 1,
        accountId: 1,
        securityId: 'A',
        purchaseDate: '2026-01-02',
        sequence: 1,
        amount: '10.000000',
        price: '1000.000000',
        exchangeRate: null,
        basisDate: null,
        saleDate: null,
        ...values,
      }) as PurchaseDateBalance;
    const SPLIT = [splitOf('2026-06-01')];
    const values = ({ amount, price, basisDate, saleDate }: PurchaseDateBalance) => ({
      amount, price, basisDate, saleDate,
    });
    const costOf = (rows: PurchaseDateBalance[]) =>
      rows.reduce((sum, row) => sum.plus(purchaseCost(row)), new Decimal(0)).toString();

    beforeEach(() => {
      purchaseDateBalanceRepository.findOne.mockResolvedValue(null);
      purchaseDateBalanceRepository.save.mockImplementation((row: object) => Promise.resolve(row));
      purchaseDateBalanceRepository.create.mockImplementation((row: object) => row);
    });

    it('일부 매도: 행을 매도일 기준으로 다시 나타낸 뒤 나누고, 두 행의 원금 합은 그대로다', async () => {
      const source = lot();

      const sold = await writer.sell(source, '30', '2026-06-01', Currency.KRW, SPLIT);

      expect(values(sold)).toEqual({ amount: '30', price: '100', basisDate: '2026-06-01', saleDate: '2026-06-01' });
      expect(values(source)).toEqual({ amount: '70', price: '100', basisDate: '2026-06-01', saleDate: null });
      expect(costOf([source, sold])).toBe('10000');
      expect(purchaseDateBalanceRepository.findOne).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({ price: '100', basisDate: '2026-06-01' }) as object,
      });
    });

    it('분할 전날 매도는 저장값 그대로, basisDate도 null로 나눈다', async () => {
      const source = lot();

      const sold = await writer.sell(source, '3', '2026-05-31', Currency.KRW, SPLIT);

      expect(values(sold)).toEqual({ amount: '3', price: '1000.000000', basisDate: null, saleDate: '2026-05-31' });
      expect(values(source)).toEqual({ amount: '7', price: '1000.000000', basisDate: null, saleDate: null });
      expect(purchaseDateBalanceRepository.findOne).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({ basisDate: IsNull() }) as object,
      });
    });

    it('분할 후 수량을 넘으면 400이고 저장하지 않는다', async () => {
      await expect(
        writer.sell(lot(), '101', '2026-06-01', Currency.KRW, SPLIT),
      ).rejects.toBeInstanceOf(BadRequestException);
      purchaseDateBalanceRepository.find.mockResolvedValue([lot()]);
      await expect(
        writer.sellLifo(1, 1, 'A', new Decimal(101), '2026-06-01', Currency.KRW, SPLIT),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(purchaseDateBalanceRepository.save).not.toHaveBeenCalled();
    });

    it.each(['3.333333', '3.333334', '3.33333333'])(
      '3:1 병합으로 나누어떨어지지 않아도 전량 매도(%s주)가 되고 원금은 그대로다',
      async (amount) => {
        const source = lot();

        const sold = await writer.sell(source, amount, '2026-06-01', Currency.KRW, [
          splitOf('2026-06-01', '3.000000', '1.000000'),
        ]);

        expect(sold).toBe(source);
        expect(values(sold)).toEqual({ amount: '3.333333', price: '3000', basisDate: '2026-06-01', saleDate: '2026-06-01' });
        expect(costOf([sold])).toBe('10000');
      },
    );

    it('LIFO: 분할 전·후 매수분을 매도일 기준으로 맞춰 최근 것부터 판다. 팔지 않은 행은 저장하지 않는다', async () => {
      const recent = lot({ purchaseDate: '2026-07-01', amount: '20.000000', price: '110.000000' });
      const middle = lot({ purchaseDate: '2026-03-02' });
      const oldest = lot();
      purchaseDateBalanceRepository.find.mockResolvedValue([recent, middle, oldest]);

      const sold = await writer.sellLifo(1, 1, 'A', new Decimal(50), '2026-08-01', Currency.KRW, SPLIT);

      expect(sold.map(values)).toEqual([
        { amount: '20.000000', price: '110.000000', basisDate: null, saleDate: '2026-08-01' },
        { amount: '30', price: '100', basisDate: '2026-08-01', saleDate: '2026-08-01' },
      ]);
      expect(values(middle)).toEqual({ amount: '70', price: '100', basisDate: '2026-08-01', saleDate: null });
      expect(purchaseDateBalanceRepository.save.mock.calls.flat()).not.toContain(oldest);
    });

    it('LIFO: 3:1 병합으로 반올림된 행이 여러 개여도 증권사 수량 그대로 전량 매도된다', async () => {
      const lots = [1, 2, 3].map((sequence) => lot({ sequence }));
      purchaseDateBalanceRepository.find.mockResolvedValue(lots);

      const sold = await writer.sellLifo(1, 1, 'A', new Decimal(10), '2026-06-01', Currency.KRW, [
        splitOf('2026-06-01', '3.000000', '1.000000'),
      ]);

      expect(sold).toHaveLength(3);
      expect(lots.every((row) => row.saleDate === '2026-06-01')).toBe(true);
      expect(costOf(sold)).toBe('30000');
    });
  });
});
