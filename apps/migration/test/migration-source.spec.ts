import { migrationSource, toKebabCase } from '../src/migration-source.js';

describe('migrationSource', () => {
  it('이름 끝에 timestamp를 붙이고 SQL을 순서대로 넣는다', () => {
    const source = migrationSource('AddStockSplit', 1798383121848, {
      up: ['CREATE TABLE `a` (`b` int COMMENT "x")', 'ALTER TABLE `a` ADD `c` int'],
      down: ['DROP TABLE `a`'],
    });

    expect(source).toContain('export class AddStockSplit1798383121848');
    expect(source).toContain("name = 'AddStockSplit1798383121848';");
    expect(source).toContain(
      String.raw`query("CREATE TABLE \`a\` (\`b\` int COMMENT \"x\")")`.replaceAll('\\`', '`'),
    );
    expect(source.indexOf('CREATE TABLE')).toBeLessThan(source.indexOf('ALTER TABLE'));
    expect(source.indexOf('ALTER TABLE')).toBeLessThan(source.indexOf('DROP TABLE'));
  });
});

describe('toKebabCase', () => {
  it('PascalCase를 파일 이름으로 바꾼다', () => {
    expect(toKebabCase('AddStockSplit')).toBe('add-stock-split');
    expect(toKebabCase('Baseline')).toBe('baseline');
  });
});
