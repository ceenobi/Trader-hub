import { ButtonLink } from "@/components/ui/button-link";
import ProductForm from "@/features/products/product-form";
import { ChevronLeft } from "lucide-react";
import { useNavigate } from "react-router";

export default function AddProducts() {
  const navigate = useNavigate();

  return (
    <div className="container mx-auto space-y-6 px-4 pb-8">
      <header className="hidden md:flex items-center gap-4">
        <ButtonLink
          aria-label="Back to products"
          to="/dashboard/products"
          className="flex size-11 items-center justify-center rounded-full p-2 text-mainBlack hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-mainGreen"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" />
        </ButtonLink>
        <div>
          <p className="text-sm font-medium text-softGray">Product</p>
          <h1 className="truncate text-xl font-semibold text-mainBlack lg:text-3xl">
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
