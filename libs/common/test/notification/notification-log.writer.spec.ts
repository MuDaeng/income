import { LessThan, QueryFailedError, type Repository } from 'typeorm';
import type { NotificationLog } from '../../src/notification/notification-log.entity.js';
import { NotificationLogWriter } from '../../src/notification/notification-log.writer.js';
import { NotificationType } from '../../src/notification/notification-type.enum.js';

const dbError = (code: string) =>
  new QueryFailedError('INSERT', [], Object.assign(new Error(code), { code }));

describe('NotificationLogWriter', () => {
  const repository = { insert: vi.fn(), delete: vi.fn() };
  const writer = new NotificationLogWriter(
    repository as unknown as Repository<NotificationLog>,
  );
  const claim = () => writer.claim(1, NotificationType.EX_DIVIDEND, '2026-12-28');

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('행을 넣으면 true, 이미 있으면 false', async () => {
    repository.insert.mockResolvedValueOnce({});
    await expect(claim()).resolves.toBe(true);
    expect(repository.insert).toHaveBeenCalledWith({
      userId: 1,
      type: NotificationType.EX_DIVIDEND,
      dedupeKey: '2026-12-28',
      sentAt: expect.any(Date) as Date,
    });

    repository.insert.mockRejectedValueOnce(dbError('ER_DUP_ENTRY'));
    await expect(claim()).resolves.toBe(false);
  });

  it('중복이 아닌 오류는 그대로 던진다', async () => {
    repository.insert.mockRejectedValue(dbError('ER_LOCK_DEADLOCK'));
    await expect(claim()).rejects.toThrow('ER_LOCK_DEADLOCK');
  });

  it('오래된 기록을 지운다', async () => {
    const before = new Date('2026-09-28T15:00:00Z');
    repository.delete.mockResolvedValue({ affected: 4 });
    await expect(writer.deleteBefore(before)).resolves.toEqual({ deleted: 4 });
    expect(repository.delete).toHaveBeenCalledWith({ sentAt: LessThan(before) });
  });
});
