import Button from "./Button";
import { PAGE_SIZES } from "../lib/paging";


interface TablePagerProps {
  total: number; // rows after filtering
  page: number; // 1-based, already clamped to the last page
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  /** e.g. " (51 products in total)" when filters are on */
  note?: string;
}

/** The footer under a table: rows per page, which rows are showing, and Previous / Next */
export default function TablePager({ total, page, pageSize, onPage, onPageSize, note = "" }: TablePagerProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total ? (page - 1) * pageSize + 1 : 0;
  const last = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap gap-3 justify-between items-center py-3.5 px-5 border-t border-line-soft text-sm text-muted">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="h-9 px-2 rounded-lg border border-input bg-white text-sm text-ink"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span aria-live="polite">
          {total ? `Showing ${first}–${last} of ${total}` : "Showing 0"}
          {note}
        </span>
      </div>
      <nav aria-label="Pages" className="flex items-center gap-2">
        <Button className="px-3.5 text-sm font-normal" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="px-1 text-ink">
          Page {page} of {pages}
        </span>
        <Button className="px-3.5 text-sm font-normal" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </nav>
    </div>
  );
}
