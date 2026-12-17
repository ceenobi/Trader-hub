import type { ReactNode } from "react";
import {
  rowPaginationFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import DataTablePagination from "@/components/ui/data-table-pagination";
import { Link, useNavigate } from "react-router";

const DATA_TABLE_FEATURES = tableFeatures({
  rowPaginationFeature,
});

export type DataTableColumn<TData extends RowData> = ColumnDef<
  typeof DATA_TABLE_FEATURES,
  TData
>;

type DataTableProps<TData extends RowData> = {
  columns: DataTableColumn<TData>[];
  data: TData[];
  totalRows?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  getRowId: (row: TData) => string;
  renderMobileCard: (row: TData) => ReactNode;
  getRowHref?: (row: TData) => string;
  getRowLabel?: (row: TData) => string;
  emptyMessage?: string;
};

export default function DataTable<TData extends RowData>({
  columns,
  data,
  totalRows,
  page = 1,
  pageSize = data.length || 10,
  onPageChange,
  onPageSizeChange,
  getRowId,
  renderMobileCard,
  getRowHref,
  getRowLabel,
  emptyMessage = "No results found.",
}: DataTableProps<TData>) {
  const navigate = useNavigate();
  const hasPagination = Boolean(onPageChange && onPageSizeChange);
  const table = useTable({
    features: DATA_TABLE_FEATURES,
    columns,
    data,
    getRowId,
    rowCount: totalRows ?? data.length,
    manualPagination: hasPagination,
    state: {
      pagination: { pageIndex: page - 1, pageSize },
    },
    onPaginationChange: (updater) => {
      if (!onPageChange || !onPageSizeChange) return;

      const currentPagination = { pageIndex: page - 1, pageSize };
      const nextPagination =
        typeof updater === "function" ? updater(currentPagination) : updater;

      if (nextPagination.pageSize !== pageSize) {
        onPageSizeChange(nextPagination.pageSize);
        return;
      }
      if (nextPagination.pageIndex + 1 !== page) {
        onPageChange(nextPagination.pageIndex + 1);
      }
    },
  });
  const rows = table.getRowModel().rows;

  return (
    <div className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-card">
      <div className="hidden overflow-x-auto md:block">
        <Table className="min-w-full">
          <TableHeader className="bg-surface-subtle/70">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-softGray"
                  >
                    {header.isPlaceholder ? null : (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const rowHref = getRowHref?.(row.original);
              const rowLabel = getRowLabel?.(row.original);

              return (
                <TableRow
                  key={row.id}
                  aria-label={rowHref ? `View ${rowLabel ?? "item"}` : undefined}
                  className={`h-16 border-border-soft/70 transition-colors ${
                    rowHref
                      ? "cursor-pointer hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      : ""
                  }`}
                  onClick={(event) => {
                    if (
                      !rowHref ||
                      (event.target instanceof Element &&
                        event.target.closest(
                          "a, button, input, select, textarea",
                        ))
                    ) {
                      return;
                    }
                    navigate(rowHref);
                  }}
                  onKeyDown={(event) => {
                    if (
                      rowHref &&
                      event.target === event.currentTarget &&
                      event.key === "Enter"
                    ) {
                      event.preventDefault();
                      navigate(rowHref);
                    }
                  }}
                  role={rowHref ? "link" : undefined}
                  tabIndex={rowHref ? 0 : undefined}
                >
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className="px-4 py-2">
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
            {rows.length === 0 && (
              <TableRow>
                <TableCell
                  className="h-32 text-center text-sm text-softGray"
                  colSpan={columns.length}
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="space-y-3 p-3 md:hidden">
        {rows.map((row) => {
          const card = renderMobileCard(row.original);
          const rowHref = getRowHref?.(row.original);

          return rowHref ? (
            <Link
              key={row.id}
              aria-label={`View ${getRowLabel?.(row.original) ?? "item"}`}
              className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              to={rowHref}
            >
              {card}
            </Link>
          ) : (
            <div key={row.id}>{card}</div>
          );
        })}
        {rows.length === 0 && (
          <p className="py-8 text-center text-sm text-softGray">
            {emptyMessage}
          </p>
        )}
      </div>

      {hasPagination && (
        <DataTablePagination
          pageIndex={page - 1}
          pageSize={pageSize}
          pageCount={table.getPageCount()}
          totalRows={table.getRowCount()}
          canGoPrevious={table.getCanPreviousPage()}
          canGoNext={table.getCanNextPage()}
          onPageChange={(nextPageIndex) => table.setPageIndex(nextPageIndex)}
          onPageSizeChange={(nextPageSize) => table.setPageSize(nextPageSize)}
        />
      )}
    </div>
  );
}
