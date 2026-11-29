import {Column, Entity, PrimaryColumn} from "typeorm";
import {BaseTimeEntity} from "../base/base-time.entity.js";
import {SecurityType} from "./security-type.enum.js";
import {Currency} from "./currency.enum.js";
import {SecurityMarket} from "./security-market.enum.js";

@Entity()
export class Security extends BaseTimeEntity {
    @PrimaryColumn()
    id: string;

    @Column({type: 'enum', enum: SecurityType})
    type: SecurityType;

    @Column()
    symbol: string;

    @Column()
    name: string;

    @Column()
    shortenedName: string;

    @Column({type: 'enum', enum: Currency})
    currency: Currency;

    /**
     * 상장 시장 (Toss 종목 가져오기가 채움). 미국 종목의 KIS 해외 시세 거래소 코드(NAS·NYS·AMS)를 정하는 데 쓴다.
     * 컬럼 추가 전에 저장한 행은 다음 종목 배치까지 null
     */
    @Column({type: 'enum', enum: SecurityMarket, nullable: true})
    market: SecurityMarket | null;
}