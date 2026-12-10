import { Skeleton } from "@/components/ui/skeleton";

type ProductPageSkeletonVariant =
  | "inventory"
  | "table"
  | "detail"
  | "form"
  | "locations";

function ProductTableSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-3xl border border-border-soft bg-white"
    >
      <div className="hidden md:block">
        <div className="flex h-12 items-center gap-6 border-b border-border-soft bg-surface-subtle px-4">
          {[36, 20, 16, 16, 20].map((width, index) => (
            <Skeleton
              className="h-3"
              key={index}
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
        {Array.from({ length: 5 }, (_, index) => (
          <div
            className="flex h-18 items-center gap-6 border-b border-border-soft px-4 last:border-b-0"
            key={index}
          >
            <div className="flex min-w-48 flex-2 items-center gap-3">
              <Skeleton className="size-11 shrink-0 rounded-xl" />
              <div className="w-full space-y-2">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
        ))}
      </div>
      <div className="space-y-3 p-3 md:hidden">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            className="space-y-4 rounded-2xl border border-border-soft p-4"
            key={index}
          >
            <div className="flex items-center gap-3">
              <Skeleton className="size-14 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-8 w-20 rounded-full" />
            </div>
            <Skeleton className="h-10 w-full" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
            </div>
            <Skeleton className="h-9 w-full rounded-xl" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3 border-t border-border-soft px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-11 w-52 self-end rounded-xl" />
      </div>
    </div>
  );
}

function InventorySkeleton() {
  return (
    <div className="space-y-6 container mx-auto px-4 pb-8">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-32 rounded-3xl" />
        <Skeleton className="h-32 rounded-3xl" />
        <Skeleton className="h-32 rounded-3xl sm:col-span-2 xl:col-span-1" />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Skeleton className="h-12 flex-1 rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-2xl sm:w-44" />
        <Skeleton className="h-12 w-full rounded-2xl sm:w-40" />
      </div>
      <ProductTableSkeleton />
    </div>
  );
}

function ProductDetailSkeleton() {
  return (
    <div className="container mx-auto px-4 pb-8 space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-52 max-w-[55vw]" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 w-20 rounded-full" />
          <Skeleton className="h-11 w-28 rounded-full" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Skeleton className="aspect-2/1 rounded-3xl sm:aspect-[2.4/1] lg:aspect-[2.9/1]" />
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <div className="space-y-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-4 w-24" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-20 rounded-2xl" />
            </div>
          </div>
        </div>
        <div className="space-y-4">
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-36 rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductFormSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Skeleton className="size-11 shrink-0 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-7 w-48 max-w-[65vw]" />
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,0.9fr)]">
        <div className="space-y-5">
          <div className="space-y-5 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-5 w-36" />
            <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-14 rounded-2xl" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-14 rounded-2xl" />
              <Skeleton className="h-14 rounded-2xl" />
            </div>
          </div>
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-5 w-36" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-14 rounded-2xl" />
              <Skeleton className="h-14 rounded-2xl" />
              <Skeleton className="h-14 rounded-2xl" />
            </div>
          </div>
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-12 rounded-2xl" />
            <Skeleton className="h-14 rounded-2xl" />
            <Skeleton className="h-14 rounded-2xl" />
            <Skeleton className="h-11 rounded-full" />
          </div>
          <div className="space-y-4 rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
          </div>
        </div>
        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Skeleton className="aspect-4/3 rounded-3xl" />
          <Skeleton className="h-36 rounded-3xl" />
          <Skeleton className="h-12 rounded-full" />
          <Skeleton className="h-12 rounded-full" />
        </aside>
      </div>
    </div>
  );
}

function LocationsSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="space-y-3"
    >
      {Array.from({ length: 2 }, (_, index) => (
        <div
          className="container mx-auto px-4 pb-8 flex min-h-16 items-center gap-3 border-b py-3 last:border-b-0"
          key={index}
        >
          <Skeleton className="size-10 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36 max-w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-12 w-36 rounded-xl" />
        </div>
      ))}
    </div>
  );
}

export default function ProductPageSkeleton({
  variant,
}: {
  variant: ProductPageSkeletonVariant;
}) {
  return (
    <div aria-busy="true" aria-label="Loading product content" role="status">
      <span className="sr-only">Loading product content…</span>
      {variant === "inventory" && <InventorySkeleton />}
      {variant === "table" && <ProductTableSkeleton />}
      {variant === "detail" && <ProductDetailSkeleton />}
      {variant === "form" && <ProductFormSkeleton />}
      {variant === "locations" && <LocationsSkeleton />}
    </div>
  );
}
