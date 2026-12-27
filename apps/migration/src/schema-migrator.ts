import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { databaseOptions } from '@app/common';
import type { MigrationSql } from './migration-source.js';

/** @app/common을 불러오면 등록되는 @Entity 클래스 전부 (엔티티는 모두 libs/common에 있다) */
export const allEntities = () =>
  getMetadataArgsStorage()
    .tables.filter((table) => table.type === 'regular')
    .map((table) => table.target);

export const createMigrationDataSource = (
  db: Parameters<typeof databaseOptions>[0],
): DataSource =>
  new DataSource({ ...databaseOptions(db), entities: allEntities() });

/** 지금 DB 스키마를 엔티티에 맞추는 데 필요한 SQL. 실행하지 않는다. up이 비어 있으면 차이가 없다 */
export const schemaDifference = async (
  dataSource: DataSource,
): Promise<MigrationSql> => {
  const { upQueries, downQueries } = await dataSource.driver
    .createSchemaBuilder()
    .log();
  return {
    up: upQueries.map(({ query }) => query),
    down: downQueries.map(({ query }) => query).reverse(),
  };
};
