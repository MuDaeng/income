import { Decimal } from 'decimal.js';

/** 금액·수량들의 합. null(환율 없음 등)은 건너뛴다 */
export const sumDecimals = (values: (Decimal.Value | null)[]): Decimal =>
  values.reduce<Decimal>(
    (acc, value) => (value === null ? acc : acc.plus(value)),
    new Decimal(0),
  );
