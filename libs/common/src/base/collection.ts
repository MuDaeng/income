/** rows를 keyOf 값으로 묶는다. Map은 키가 처음 나온 순서, 각 묶음은 rows 순서를 따른다 */
export function groupBy<T>(
  rows: Iterable<T>,
  keyOf: (row: T) => string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  return groups;
}
