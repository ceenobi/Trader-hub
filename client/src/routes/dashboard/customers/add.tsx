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
    <div className="container mx-auto space-y-5 px-4 pb-8">
      <header className="flex items-center gap-4">
        <ButtonLink
          aria-label="Back to customers"
          className="flex size-11 shrink-0 items-center justify-center rounded-full p-2"
          to="/dashboard/customers"
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" />
        </ButtonLink>
        <div className="min-w-0">
          <p className="hidden text-caption font-medium text-ink-500 md:block">
            Clients
          </p>
          <h1 className="truncate text-title font-semibold text-mainBlack lg:text-heading">
            Add customer
          </h1>
        </div>
      </header>

      <section className="rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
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
