/** catch한 값의 메시지 (Error가 아니면 문자열로 바꾼다) */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
