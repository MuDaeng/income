import {
  Currency,
  type KisClient,
  type KisFaceValueChangeItem,
  type Security,
  StockSplitSource,
  type StockSplitWriter,
} from '@app/common';
import { StockSplitFetcher } from '../../src/security/stock-split.fetcher.js';

const SECURITY = { id: 'KR7000000009', symbol: '000000', currency: Currency.KRW } as Security;
const APPLE = { id: 'US0378331005', symbol: 'AAPL', currency: Currency.USD } as Security;
const item = (before: string, after: string, list_dt: string): KisFaceValueChangeItem => ({
  record_date: '20250120',
  sht_cd: '000000',
  inter_bf_face_amt: before,
  inter_af_face_amt: after,
  list_dt,
});

describe('StockSplitFetcher.fetchAndSave', () => {
  const getFaceValueChanges = vi.fn<KisClient['getFaceValueChanges']>();
  const saveCollected = vi.fn<StockSplitWriter['saveCollected']>();
  const fetcher = new StockSplitFetcher(
    { getFaceValueChanges } as unknown as KisClient,
    { saveCollected } as unknown as StockSplitWriter,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('액면가 변경을 비율로 바꿔 변경상장일로 저장하고, 상장일이 없거나 액면가가 0·그대로인 행은 뺀다', async () => {
    getFaceValueChanges.mockResolvedValue([
      item('000000500', '000000100', '2020/03/02'),
      item('000000500', '000002500', '2025/02/20'),
      item('000001000', '000001500', '2025/03/20'),
      item('000000500', '000000100', ''),
      item('000000000', '000000100', '2025/02/20'),
      item('000000500', '000000500', '2025/02/20'),
    ]);
    saveCollected.mockResolvedValue(3);

    await expect(fetcher.fetchAndSave(SECURITY, '2000-01-01', '2027-12-28')).resolves.toEqual({
      fetched: 6,
      saved: 3,
    });
    expect(getFaceValueChanges).toHaveBeenCalledWith('000000', '20000101', '20271228');
    expect(saveCollected).toHaveBeenCalledWith(
      StockSplitSource.KIS,
      [
        // 1주 → 5주 분할, 5주 → 1주 병합, 3주 → 2주 병합
        { id: SECURITY.id, effectiveDate: '2020-03-02', ratioFrom: '1.000000', ratioTo: '5.000000' },
        { id: SECURITY.id, effectiveDate: '2025-02-20', ratioFrom: '5.000000', ratioTo: '1.000000' },
        { id: SECURITY.id, effectiveDate: '2025-03-20', ratioFrom: '1500.000000', ratioTo: '1000.000000' },
      ],
      { today: '2026-12-28', securityId: SECURITY.id },
    );
  });

  it('KRW가 아니면 KIS를 부르지 않는다', async () => {
    await expect(
      fetcher.fetchAndSave(APPLE, '2000-01-01', '2027-12-28'),
    ).resolves.toEqual({ fetched: 0, saved: 0 });
    expect(getFaceValueChanges).not.toHaveBeenCalled();
  });
});
