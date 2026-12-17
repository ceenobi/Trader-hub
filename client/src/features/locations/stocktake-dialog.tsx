import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Modal from "@/components/ui/modal";
import { useStocktake } from "@/features/locations/api";
import type { ProductListItem } from "@/types";

type CountRow = {
  key: string;
  productId: string;
  variantKey?: string;
  label: string;
  variantLabel?: string;
  current: number;
};

const buildRows = (products: ProductListItem[], storeId: string): CountRow[] =>
  products.flatMap((product) =>
    product.variants.map((variant) => {
      const stock = variant.stockByLocation.find(
        (row) => row.storeId === storeId && (row.condition ?? "new") === "new",
      );
      return {
        key: `${product._id}:${variant.key}`,
        productId: product._id,
        ...(variant.key !== "default" && { variantKey: variant.key }),
        label: product.name,
        variantLabel:
          Object.values(variant.options).join(" / ") || undefined,
        current: stock?.quantity ?? 0,
      };
    }),
  );

export default function StocktakeDialog({
  isOpen,
  onOpenChange,
  products,
  storeId,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  products: ProductListItem[];
  storeId: string;
}) {
  const stocktake = useStocktake(storeId);
  const rows = useMemo(
    () => buildRows(products, storeId),
    [products, storeId],
  );
  const [counts, setCounts] = useState<Record<string, string>>({});

  const entered = rows.filter((row) => counts[row.key] !== undefined && counts[row.key] !== "");
  const invalid = entered.filter((row) => {
    const value = Number(counts[row.key]);
    return !Number.isInteger(value) || value < 0;
  });
  const changed = entered.filter(
    (row) => Number(counts[row.key]) !== row.current,
  );

  const reset = () => setCounts({});

  const submit = () => {
    if (invalid.length > 0) {
      toast.error("Counts must be whole numbers of zero or more.");
      return;
    }
    if (entered.length === 0) {
      toast.error("Enter at least one counted quantity.");
      return;
    }
    if (entered.length > 200) {
      toast.error("Count at most 200 rows at a time.");
      return;
    }

    stocktake.mutate(
      {
        items: entered.map((row) => ({
          productId: row.productId,
          ...(row.variantKey && { variantKey: row.variantKey }),
          countedQuantity: Number(counts[row.key]),
        })),
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
          onOpenChange(false);
          reset();
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <Modal
      description="Enter what you actually counted. Rows left blank are not changed."
      isOpen={isOpen}
      setIsOpen={(open) => {
        onOpenChange(open);
        if (!open) reset();
      }}
      title="Count stock"
    >
      <div className="space-y-4 pt-4">
        <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {rows.map((row) => {
            const value = counts[row.key];
            const counted = value === undefined || value === "" ? null : Number(value);
            return (
              <div
                className="flex items-center gap-3 rounded-xl border border-border-soft px-3 py-2"
                key={row.key}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-mainBlack">
                    {row.label}
                  </p>
                  <p className="truncate text-xs text-softGray">
                    {row.variantLabel ? `${row.variantLabel} · ` : ""}
                    system says {row.current}
                  </p>
                </div>
                <Input
                  aria-label={`Counted quantity for ${row.label}${row.variantLabel ? ` ${row.variantLabel}` : ""}`}
                  className="h-11 w-20 shrink-0 rounded-lg text-center tabular-nums"
                  min="0"
                  onChange={(event) =>
                    setCounts((current) => ({
                      ...current,
                      [row.key]: event.currentTarget.value,
                    }))
                  }
                  placeholder={String(row.current)}
                  step="1"
                  type="number"
                  value={value ?? ""}
                />
                <span
                  className={`w-12 shrink-0 text-right text-xs font-semibold ${
                    counted === null || counted === row.current
                      ? "text-softGray"
                      : counted > row.current
                        ? "text-status-healthy"
                        : "text-status-low"
                  }`}
                >
                  {counted === null || counted === row.current
                    ? "—"
                    : `${counted - row.current > 0 ? "+" : ""}${counted - row.current}`}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-sm text-softGray">
          {entered.length} counted · {changed.length} changed
        </p>

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={stocktake.isPending}
            onClick={submit}
            type="button"
          >
            {stocktake.isPending ? "Saving…" : "Save count"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
