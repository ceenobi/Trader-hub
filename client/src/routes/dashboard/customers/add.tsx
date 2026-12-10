import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { ButtonLink } from "@/components/ui/button-link";
import CustomerForm from "@/features/customers/customer-form";
import { useCreateCustomer } from "@/features/customers/api";

export default function AddCustomer() {
  const navigate = useNavigate();
  const createCustomer = useCreateCustomer();

  return (
    <div className="container mx-auto space-y-6 px-4 pb-8">
      <header className="hidden md:flex items-center gap-4">
        <ButtonLink
          aria-label="Back to customers"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/customers"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div>
          <p className="text-sm font-medium text-softGray">Clients</p>
          <h1 className="text-xl font-semibold text-mainBlack lg:text-2xl">
            Add customer
          </h1>
        </div>
      </header>

      <section className="rounded-3xl border border-border-soft bg-white p-5 sm:p-6">
        <CustomerForm
          isSaving={createCustomer.isPending}
          onSubmit={(values) =>
            createCustomer.mutate(values, {
              onSuccess: (response) => {
                toast.success(response.message);
                navigate(
                  `/dashboard/customers/${encodeURIComponent(response.body._id)}`,
                );
              },
              onError: (error) => toast.error(error.message),
            })
          }
          submitLabel="Save customer"
        />
      </section>
    </div>
  );
}
