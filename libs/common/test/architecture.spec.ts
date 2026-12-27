import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CLAUDE.md 규칙 중 소스 문자열로 확인할 수 있는 것을 강제하는 아키텍처 테스트.
 * oxlint에 no-restricted-syntax가 없어서 lint 대신 소스 파일을 읽어 검사한다.
 * 대상은 apps/와 libs/ 아래 프로젝트들(apps/api, apps/batch, libs/common)이다.
 */
const ROOT = resolve(import.meta.dirname, '../../..');
const PROJECT_PARENTS = ['apps', 'libs'];

/** 저장소 기준 경로(슬래시 구분)로 바꾼 파일 목록 */
function filesUnder(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((file) => `${dir}/${file.replaceAll('\\', '/')}`);
}

function projects(): string[] {
  return PROJECT_PARENTS.flatMap((parent) =>
    readdirSync(join(ROOT, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`),
  );
}

/** 각 프로젝트 src/ 아래의 .ts 소스(테스트 제외) */
function sourceFiles(): string[] {
  return projects()
    .flatMap((project) => filesUnder(`${project}/src`))
    .filter((file) => file.endsWith('.ts'));
}

/**
 * 주석을 지운다. 문자열 안의 'https://'처럼 앞에 공백이 없는 //는 남긴다.
 * 줄 번호를 유지하려고 블록 주석의 줄바꿈은 남긴다.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ''))
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}

/** pattern이 나온 곳을 'file:line' 목록으로 돌려준다 */
function findViolations(files: string[], pattern: RegExp): string[] {
  return files.flatMap((file) =>
    stripComments(readFileSync(join(ROOT, file), 'utf8'))
      .split('\n')
      .flatMap((line, index) => (pattern.test(line) ? [`${file}:${index + 1}`] : [])),
  );
}

describe('아키텍처 규칙', () => {
  it('검사 대상 소스를 찾는다', () => {
    expect(sourceFiles()).toContain('libs/common/src/base/iso-date.ts');
    expect(sourceFiles()).toContain('apps/api/src/api.module.ts');
  });

  it("시간대 이름은 'Asia/Seoul'·'America/New_York' 문자열 대신 SEOUL_TIME_ZONE·US_EASTERN_TIME_ZONE을 쓴다", () => {
    const files = sourceFiles().filter(
      (file) => file !== 'libs/common/src/base/iso-date.ts',
    );
    expect(findViolations(files, /['"`](Asia\/Seoul|America\/New_York)['"`]/)).toEqual([]);
  });

  it('데이터 접근은 주입한 Repository 메서드로만 한다 (createQueryBuilder, query(), getRepository 금지)', () => {
    // migration과 그 파일을 만드는 코드는 스키마를 바꾸는 SQL이라 예외
    const files = sourceFiles().filter(
      (file) =>
        !file.startsWith('libs/common/src/migration/') &&
        file !== 'apps/migration/src/migration-source.ts',
    );
    expect(
      findViolations(
        files,
        /\bcreateQueryBuilder\b|\.query\s*\(|\bgetRepository\s*\(/,
      ),
    ).toEqual([]);
  });

  it('upsert는 upsertInChunks로만 한다 (repository.upsert를 직접 부르면 updatedIp가 갱신되지 않음)', () => {
    const files = sourceFiles().filter(
      (file) => file !== 'libs/common/src/base/upsert-in-chunks.ts',
    );
    expect(findViolations(files, /\.upsert\s*\(/)).toEqual([]);
  });

  it('순환 의존을 forwardRef나 ModuleRef로 우회하지 않는다', () => {
    expect(findViolations(sourceFiles(), /\bforwardRef\b|\bModuleRef\b/)).toEqual([]);
  });

  it('컨트롤러는 @Req()·@Res() 대신 파라미터 데코레이터로 입력을 받는다', () => {
    const controllers = sourceFiles().filter((file) => file.endsWith('.controller.ts'));
    expect(controllers.length).toBeGreaterThan(0);
    expect(
      findViolations(controllers, /@(Req|Res|Request|Response)\s*\(/),
    ).toEqual([]);
  });

  it('테스트 파일은 각 프로젝트의 test/ 아래에만 둔다', () => {
    const misplaced = projects()
      .flatMap((project) =>
        filesUnder(project).filter(
          (file) =>
            /\.(e2e-)?spec\.ts$/.test(file) && !file.startsWith(`${project}/test/`),
        ),
      );
    expect(misplaced).toEqual([]);
  });
});
