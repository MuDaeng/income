/** LIKE 패턴의 특수문자(\ % _)를 글자 그대로 찾도록 escape (MySQL 기본 ESCAPE 문자는 \) */
export const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, '\\$&');
