import type { MigrationInterface } from 'typeorm';
import { Baseline1798383121848 } from './1798383121848-baseline.js';

/** 실행 순서대로 적은 migration 목록. 번들로 배포하므로 파일 glob 대신 클래스를 직접 넣는다 */
export const MIGRATIONS: (new () => MigrationInterface)[] = [
  Baseline1798383121848,
];
