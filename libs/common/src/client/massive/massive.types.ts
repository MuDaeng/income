/** Custom Bars(OHLC) 응답의 바 하나. 외환은 체결가가 아니라 호가(bid/ask)로 만든 값 */
export interface MassiveAggregateBar {
  /** 시가 */
  o: number;
  /** 고가 */
  h: number;
  /** 저가 */
  l: number;
  /** 종가 */
  c: number;
  /** 구간 시작 시각 (Unix 밀리초, UTC) */
  t: number;
  v?: number;
  vw?: number;
  n?: number;
}

/** Daily Market Summary(grouped daily)의 행 하나. `T`는 티커 */
export interface MassiveGroupedBar extends MassiveAggregateBar {
  T: string;
}

export interface MassiveGroupedResponse {
  status: string;
  resultsCount?: number;
  results?: MassiveGroupedBar[];
}

export interface MassiveAggregatesResponse {
  ticker: string;
  status: string;
  resultsCount?: number;
  results?: MassiveAggregateBar[];
}

/** Dividends(/stocks/v1/dividends)의 현금배당 한 건. 날짜는 'YYYY-MM-DD' (없을 수 있음) */
export interface MassiveDividend {
  id: string;
  ticker: string;
  /** 주당 배당금 (currency 기준) */
  cash_amount: number;
  currency: string;
  declaration_date?: string;
  ex_dividend_date?: string;
  record_date?: string;
  pay_date?: string;
  frequency?: number;
  /** recurring, special, supplemental, irregular, unknown */
  distribution_type?: string;
}

/** Splits(/stocks/v1/splits)의 분할 한 건. 옛 split_from주 → 새 split_to주 (3:1 분할은 1 → 3) */
export interface MassiveSplit {
  id: string;
  ticker: string;
  /** 새 주식 수로 거래를 시작하는 날 'YYYY-MM-DD' (미국 날짜) */
  execution_date: string;
  split_from: number;
  split_to: number;
  /** forward_split, reverse_split, stock_dividend */
  adjustment_type?: string;
  historical_adjustment_factor?: number;
}

export interface MassiveSplitsResponse {
  status: string;
  results?: MassiveSplit[];
  next_url?: string;
}

export interface MassiveDividendsResponse {
  status: string;
  results?: MassiveDividend[];
  /** 다음 페이지 URL (Authorization 헤더는 그대로 보내야 함) */
  next_url?: string;
}

/** GET /v1/marketstatus/upcoming 한 행. 조기 폐장일에는 open·close 시각도 온다 */
export interface MassiveMarketHoliday {
  /** 'YYYY-MM-DD' (미국 날짜) */
  date: string;
  /** 'NYSE'·'NASDAQ' 등 */
  exchange: string;
  name: string;
  /** 'closed' 휴장, 'early-close' 조기 폐장 */
  status: string;
}
