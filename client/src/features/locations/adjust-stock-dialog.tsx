import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Modal from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAdjustStock } from "@/features/locations/api";
import type {
  ProductListItem,
  StockAdjustmentReason,
} from "@/types";

const REASONS: Array<{ value: StockAdjustmentReason; label: string }> = [
  { value: "correction", label: "Correct count" },
  { value: "damaged", label: "Damaged" },
  { value: "lost", label: "Lost" },
  { value: "expired", label: "Expired" },
];

const getCurrentQuantity = (
  product: ProductListItem | undefined,
  variantKey: string,
  storeId: string,
) => {
  if (!product) return 0;
  const variant = product.variants.find((item) => item.key === variantKey);
  const stock = (variant?.stockByLocation ?? product.stockByLocation).find(
    (row) => row.storeId === storeId && (row.condition ?? "new") === "new",
  );
  return stock?.quantity ?? 0;
};

export default function AdjustStockDialog({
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
  const adjustStock = useAdjustStock(storeId);
  const [productId, setProductId] = useState("");
  const [variantKey, setVariantKey] = useState("");
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState<StockAdjustmentReason>("correction");
  const [note, setNote] = useState("");

  const product = products.find((item) => item._id === productId);
  const variants = product?.variants ?? [];
  const activeVariantKey = variantKey || variants[0]?.key || "default";
  const currentQuantity = getCurrentQuantity(
    product,
    activeVariantKey,
    storeId,
  );
  const newQuantity = counted === "" ? currentQuantity : Number(counted);

  const reset = () => {
    setProductId("");
    setVariantKey("");
    setCounted("");
    setReason("correction");
    setNote("");
  };

  const submit = () => {
    if (!productId) {
      toast.error("Choose a product.");
      return;
    }
    if (!Number.isInteger(newQuantity) || newQuantity < 0) {
      toast.error("Enter a whole number for the new quantity.");
      return;
    }

    adjustStock.mutate(
      {
        productId,
        ...(activeVariantKey !== "default" && { variantKey: activeVariantKey }),
        newQuantity,
        reason,
        ...(note.trim() && { note: note.trim() }),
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
      description="Record a stock correction, damage, loss, or expiry at this location."
      isOpen={isOpen}
      setIsOpen={(open) => {
        onOpenChange(open);
        if (!open) reset();
      }}
      title="Adjust stock"
    >
      <div className="space-y-4 pt-4">
        <div>
          <Label className="mb-1.5" htmlFor="adjust-product">
            Product
          </Label>
          <Select
            onValueChange={(value) => {
              setProductId(value ?? "");
              setVariantKey("");
              setCounted("");
            }}
            value={productId || null}
          >
            <SelectTrigger
              className="py-5 w-full rounded-xl border-border-soft bg-card"
              id="adjust-product"
            >
              <SelectValue>
                {product?.name ?? "Choose a product"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {products.map((item) => (
                <SelectItem key={item._id} value={item._id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {variants.length > 1 && (
          <div>
            <Label className="mb-1.5" htmlFor="adjust-variant">
              Variant
            </Label>
            <Select
              onValueChange={(value) => {
                setVariantKey(value ?? "");
                setCounted("");
              }}
              value={activeVariantKey}
            >
              <SelectTrigger
                className="py-5 w-full rounded-xl border-border-soft bg-card"
                id="adjust-variant"
              >
                <SelectValue>
                  {(() => {
                    const variant = variants.find(
                      (item) => item.key === activeVariantKey,
                    );
                    return variant
                      ? Object.values(variant.options).join(" / ") ||
                          variant.key
                      : activeVariantKey;
                  })()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {variants.map((variant) => (
                  <SelectItem key={variant.key} value={variant.key}>
                    {Object.values(variant.options).join(" / ") || variant.key}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5" htmlFor="adjust-quantity">
              New quantity
            </Label>
            <Input
              className="h-11 w-full rounded-xl border-border-soft bg-card tabular-nums"
              id="adjust-quantity"
              min="0"
              onChange={(event) => setCounted(event.currentTarget.value)}
              placeholder={String(currentQuantity)}
              step="1"
              type="number"
              value={counted}
            />
          </div>
          <div>
            <Label className="mb-1.5" htmlFor="adjust-reason">
              Reason
            </Label>
            <Select
              onValueChange={(value) =>
                setReason(value as StockAdjustmentReason)
              }
              value={reason}
            >
              <SelectTrigger
                className="py-5 w-full rounded-xl border-border-soft bg-card"
                id="adjust-reason"
              >
                <SelectValue>
                  {REASONS.find((option) => option.value === reason)?.label ??
                    "Reason"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <p className="rounded-xl bg-surface-subtle px-3 py-2 text-sm text-softGray">
          Currently {currentQuantity} at this location
          {counted !== "" && newQuantity !== currentQuantity
            ? ` · change ${newQuantity - currentQuantity > 0 ? "+" : ""}${newQuantity - currentQuantity}`
            : ""}
          .
        </p>

        <div>
          <Label className="mb-1.5" htmlFor="adjust-note">
            Note (optional)
          </Label>
          <Textarea
            className="min-h-20 rounded-xl border-border-soft bg-card"
            id="adjust-note"
            maxLength={280}
            onChange={(event) => setNote(event.currentTarget.value)}
            placeholder="What happened?"
            value={note}
          />
        </div>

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
            disabled={adjustStock.isPending}
            onClick={submit}
            type="button"
          >
            {adjustStock.isPending ? "Saving…" : "Save adjustment"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
