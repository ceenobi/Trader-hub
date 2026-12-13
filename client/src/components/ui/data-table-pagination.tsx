import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

type DataTablePaginationProps = {
  pageIndex: number;
  pageSize: number;
  pageCount: number;
  totalRows: number;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onPageChange: (pageIndex: number) => void;
  onPageSizeChange: (pageSize: number) => void;
};

export default function DataTablePagination({
  pageIndex,
  pageSize,
  pageCount,
  totalRows,
  canGoPrevious,
  canGoNext,
  onPageChange,
  onPageSizeChange,
}: DataTablePaginationProps) {
  const firstRow = totalRows === 0 ? 0 : pageIndex * pageSize + 1;
  const lastRow = Math.min((pageIndex + 1) * pageSize, totalRows);

  return (
    <div className="flex flex-col gap-3 border-t border-border-soft px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-body text-ink-500" aria-live="polite">
        Showing {firstRow}–{lastRow} of {totalRows}
      </p>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <label className="flex items-center gap-2 text-body text-ink-500">
          <span className="hidden sm:inline">Rows per page</span>
          <span className="sm:hidden">Rows</span>
          <select
            aria-label="Rows per page"
            className="h-11 rounded-xl border border-border-soft bg-card px-2 text-body text-mainBlack outline-none focus-visible:border-mainGreen focus-visible:ring-2 focus-visible:ring-mainGreen/30"
            onChange={(event) =>
              onPageSizeChange(Number(event.currentTarget.value))
            }
            value={pageSize}
          >
            {[5, 10, 20, 50].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-2">
          <span className="min-w-20 text-center text-body text-ink-500">
            Page {pageCount === 0 ? 0 : pageIndex + 1} of {pageCount}
          </span>
          <Button
            aria-label="Previous page"
            className="size-11 rounded-xl"
            disabled={!canGoPrevious}
            onClick={() => onPageChange(pageIndex - 1)}
            type="button"
            variant="outline"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <Button
            aria-label="Next page"
            className="size-11 rounded-xl"
            disabled={!canGoNext}
            onClick={() => onPageChange(pageIndex + 1)}
            type="button"
            variant="outline"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
