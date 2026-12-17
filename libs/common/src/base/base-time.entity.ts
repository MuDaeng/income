import {Column, CreateDateColumn, UpdateDateColumn} from "typeorm";

export abstract class BaseTimeEntity {
    @CreateDateColumn({type: 'timestamp', comment: '생성일'})
    createdAt: Date;

    @UpdateDateColumn({type: 'timestamp', comment: '수정일'})
    updatedAt: Date;

    /** 생성한 요청의 클라이언트 IP. 배치처럼 요청 없이 저장했거나 컬럼이 생기기 전 행은 null. 값은 RequestIpSubscriber가 채운다 */
    @Column({type: 'varchar', length: 45, nullable: true, comment: '생성 요청 IP'})
    createdIp: string | null;

    /** 마지막으로 수정한 요청의 클라이언트 IP. 배치가 수정하면 null. 생성할 때는 createdIp와 같다 */
    @Column({type: 'varchar', length: 45, nullable: true, comment: '수정 요청 IP'})
    updatedIp: string | null;
}