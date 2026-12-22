import { ButtonLink } from "@/components/ui/button-link";
import ProductForm from "@/features/products/product-form";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import { getSessionQuery } from "@/middlewares/auth";
import { ChevronLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";

export default function AddProducts() {
  const navigate = useNavigate();
  const sessionQuery = useQuery(getSessionQuery());
  const canManageProducts =
    sessionQuery.data?.tenantRole === "owner" ||
    sessionQuery.data?.tenantRole === "manager";

  if (sessionQuery.isPending) {
    return <ProductPageSkeleton variant="form" />;
  }

  if (!canManageProducts) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to products"
          to="/dashboard/products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <p
          className="rounded-2xl border border-border-soft bg-card p-4 text-body text-softGray"
          role="status"
        >
          Only the business owner and managers can add or edit products. You can
          still adjust stock from a location page.
        </p>
      </div>
    );
  }

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label="Back to products"
          to="/dashboard/products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-bold tracking-tight text-mainBlack lg:text-[1.75rem]">
            Add Product
          </h1>
        </div>
      </header>

      <ProductForm
        mode="dashboard"
        onComplete={() => navigate("/dashboard/products")}
      />
    </div>
  );
}
