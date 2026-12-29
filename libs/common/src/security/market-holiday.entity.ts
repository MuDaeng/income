import { Entity, PrimaryColumn } from 'typeorm';
import { BaseTimeEntity } from '../base/base-time.entity.js';
import { HolidayMarket } from './holiday-market.enum.js';

/** 주말이 아닌데 정규장이 열리지 않는 날. 조기 폐장일은 거래일이라 넣지 않는다 */
@Entity()
export class MarketHoliday extends BaseTimeEntity {
  @PrimaryColumn({ type: 'enum', enum: HolidayMarket })
  market: HolidayMarket;

  /** 그 시장의 현지 날짜 'YYYY-MM-DD' */
  @PrimaryColumn({ type: 'date' })
  date: string;
}
