import { ChevronLeft } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { usePageSeo } from "@/components/provider/seo-context";
import { ButtonLink } from "@/components/ui/button-link";
import ProductForm from "@/features/products/product-form";
import { useProduct } from "@/features/products/api";
import ProductPageSkeleton from "@/features/products/product-page-skeleton";
import { getSessionQuery } from "@/middlewares/auth";
import { useQuery } from "@tanstack/react-query";

export default function EditProduct() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const productQuery = useProduct(id);
  const sessionQuery = useQuery(getSessionQuery());
  const canManageProducts =
    sessionQuery.data?.tenantRole === "owner" ||
    sessionQuery.data?.tenantRole === "manager";

  const product = productQuery.data?.body;

  usePageSeo(
    product
      ? {
          title: `Edit ${product.name}`,
          description: `Update ${product.name}: prices, stock, and product details.`,
        }
      : null,
  );

  if (sessionQuery.isPending) {
    return <ProductPageSkeleton variant="form" />;
  }

  if (!canManageProducts) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          to="/dashboard/products"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <p
          className="rounded-2xl border border-border-soft bg-card p-4 text-body text-softGray"
          role="status"
        >
          Only the business owner and managers can edit products. You can still
          adjust stock from a location page.
        </p>
      </div>
    );
  }

  if (!id) {
    return (
      <div className="container mx-auto px-4 pb-8">
        <p
          className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          role="alert"
        >
          A product ID is required to edit this product.
        </p>
      </div>
    );
  }

  if (productQuery.isPending) {
    return <ProductPageSkeleton variant="form" />;
  }

  if (productQuery.isError || !product) {
    return (
      <div className="container mx-auto space-y-4 px-4 pb-8">
        <ButtonLink
          aria-label="Back to products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          to="/dashboard/products"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <p
          className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          role="alert"
        >
          Could not load this product. It may have been removed, or you may no
          longer have access to it.
        </p>
      </div>
    );
  }

  const productPath = `/dashboard/products/${encodeURIComponent(product._id)}/${encodeURIComponent(product.name.split(" ").join("-").toLowerCase())}`;
  const returnToProduct = () => navigate(productPath);

  return (
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label={`Back to ${product.name}`}
          to={productPath}
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <p className="text-sm font-medium text-softGray">Product</p>
          <h1 className="truncate text-xl font-semibold text-mainBlack lg:text-3xl">
            Edit {product.name}
          </h1>
        </div>
      </header>

      <ProductForm
        mode="dashboard"
        onCancel={returnToProduct}
        onComplete={returnToProduct}
        product={product}
      />
    </div>
  );
}
