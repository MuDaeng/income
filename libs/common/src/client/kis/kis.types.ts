/** POST /oauth2/tokenP 응답 */
export interface KisTokenResponse {
  access_token: string;
  token_type: string;
  /** 유효 시간(초), 보통 86400 */
  expires_in: number;
  /** 만료 시각 'YYYY-MM-DD HH:mm:ss' */
  access_token_token_expired?: string;
}

/**
 * 예탁원정보(배당일정) 한 행. 값은 모두 문자열(없으면 빈 문자열).
 * 기준일은 'YYYYMMDD', 지급일은 'YYYY/MM/DD' 형식으로 온다
 */
export interface KisDividendItem {
  /** 기준일 */
  record_date: string;
  /** 종목코드 */
  sht_cd: string;
  isin_name?: string;
  /** 배당종류 */
  divi_kind?: string;
  /** 액면가 */
  face_val?: string;
  /** 주당 현금배당금 */
  per_sto_divi_amt: string;
  /** 현금배당률(%) */
  divi_rate?: string;
  /** 주식배당률(%) */
  stk_divi_rate: string;
  /** 배당금 지급일 */
  divi_pay_dt: string;
  /** 주식배당 지급일 */
  stk_div_pay_dt: string;
  odd_pay_dt?: string;
  stk_kind?: string;
  high_divi_gb?: string;
}

/** GET /uapi/domestic-stock/v1/ksdinfo/dividend 응답 */
export interface KisDividendResponse {
  /** '0'이면 성공 */
  rt_cd: string;
  msg_cd: string;
  msg1: string;
  output1?: KisDividendItem[];
  /** 연속조회 키. 다음 요청의 CTS로 넘김 */
  CTS?: string;
}

/** 예탁원정보(액면교체 일정) 한 행. 1주가 (변경 전 액면가 ÷ 변경 후 액면가)주가 된다 */
export interface KisFaceValueChangeItem {
  /** 기준일 'YYYYMMDD' */
  record_date: string;
  /** 종목코드 */
  sht_cd: string;
  isin_name?: string;
  /** 변경 전 액면가 (예: '000000500') */
  inter_bf_face_amt: string;
  /** 변경 후 액면가 */
  inter_af_face_amt: string;
  /** 매매거래 정지 기간 'YYYY/MM/DD ~ YYYY/MM/DD' */
  td_stop_dt?: string;
  /** 새 가격으로 거래를 시작하는 날(변경상장일) 'YYYY/MM/DD', 미정이면 빈 문자열 */
  list_dt: string;
}

/** 국내휴장일조회 한 행 (주말 포함 달력 하루). 여부는 모두 'Y'·'N' */
export interface KisMarketDayItem {
  /** 기준일 'YYYYMMDD' */
  bass_dt: string;
  /** 은행 등 금융기관 영업일. 연말 폐장일(12-31)은 Y */
  bzdy_yn: string;
  /** 거래일. 주말·휴장일도 Y로 와서 쓰지 않는다 */
  tr_day_yn: string;
  /** 주식시장이 열리는 날 */
  opnd_yn: string;
  /** 주식 결제일 */
  sttl_day_yn: string;
}

/** GET /uapi/domestic-stock/v1/quotations/chk-holiday 응답 */
export interface KisMarketDayResponse {
  rt_cd: string;
  msg_cd: string;
  msg1: string;
  output?: KisMarketDayItem[];
}

/** GET /uapi/domestic-stock/v1/ksdinfo/rev-split 응답 (최대 100건, 연속조회 없음) */
export interface KisFaceValueChangeResponse {
  rt_cd: string;
  msg_cd: string;
  msg1: string;
  output1?: KisFaceValueChangeItem[];
}

/**
 * 국내주식기간별시세(일봉) 한 행. 값은 모두 문자열.
 * 그 기간에 시세가 없으면 빈 객체가 한 행 오기도 한다
 */
export interface KisDailyPriceItem {
  /** 영업일 'YYYYMMDD' */
  stck_bsop_date: string;
  /** 시가 */
  stck_oprc: string;
  /** 고가 */
  stck_hgpr: string;
  /** 저가 */
  stck_lwpr: string;
  /** 종가 */
  stck_clpr: string;
}

/** KIS 해외주식 거래소 코드 (해외주식 기간별시세 EXCD) */
export type KisOverseasExchange = 'NAS' | 'NYS' | 'AMS';

/** 해외주식 기간별시세 output2 한 행 (가격은 달러 문자열, 예: '358.5400') */
export interface KisOverseasDailyPriceItem {
  /** 거래일(현지) 'YYYYMMDD' */
  xymd: string;
  /** 종가 */
  clos: string;
  /** 시가 */
  open: string;
  /** 고가 */
  high: string;
  /** 저가 */
  low: string;
}

/** GET /uapi/overseas-price/v1/quotations/dailyprice 응답. 종목·거래소가 맞지 않으면 output2가 빈 배열 */
export interface KisOverseasDailyPriceResponse {
  rt_cd: string;
  msg_cd: string;
  msg1: string;
  output2?: Partial<KisOverseasDailyPriceItem>[];
}

/** GET /uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice 응답 */
export interface KisDailyPriceResponse {
  /** '0'이면 성공 */
  rt_cd: string;
  msg_cd: string;
  msg1: string;
  output2?: Partial<KisDailyPriceItem>[];
}
