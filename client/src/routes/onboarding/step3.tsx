import ProductForm from "@/features/products/product-form";

type Step3Props = {
  onContinue: () => void;
};

export default function Step3({ onContinue }: Step3Props) {
  return <ProductForm mode="onboarding" onComplete={onContinue} />;
}
