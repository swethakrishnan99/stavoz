export const PAGE_SIZES = [10, 25, 50];

/** Rows for one page, and the page clamped to what exists */
export function pageOf<T>(rows: T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  return { current, rows: rows.slice((current - 1) * pageSize, current * pageSize) };
}
