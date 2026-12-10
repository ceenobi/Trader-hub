import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Download, ShieldCheck, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { useNavigate, useOutletContext } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import ActionBtn from "@/components/ui/actionBtn";
import { FormBox } from "@/components/ui/formbox";
import Modal from "@/components/ui/modal";
import { api } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/constants";
import { clearOnboardingProgress } from "@/lib/onboarding-progress";
import { queryClient } from "@/lib/utils";
import { deleteAccountSchema } from "@/lib/validations";
import type {
  AccountExportResponse,
  DeleteAccountResponse,
  IUser,
} from "@/types";

export default function AccountPage() {
  const { session } = useOutletContext() as { session: IUser };
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof deleteAccountSchema>>({
    resolver: zodResolver(deleteAccountSchema),
    mode: "onChange",
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      api.get<AccountExportResponse["body"]>("/auth/account/export"),
    onSuccess: (res) => {
      const blob = new Blob([JSON.stringify(res.body, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `ojahub-account-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Your data export has been downloaded.");
    },
    onError: (error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (data: z.infer<typeof deleteAccountSchema>) =>
      api.delete<DeleteAccountResponse["body"]>("/auth/account", data),
    onSuccess: (res) => {
      clearOnboardingProgress();
      queryClient.clear();
      setDeleteOpen(false);
      toast.success(res.message);
      navigate("/", { replace: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const onDelete = (data: z.infer<typeof deleteAccountSchema>) => {
    deleteMutation.mutate(data);
  };

  return (
    <div className="container mx-auto px-4 pb-12">
      <header className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mainGreen">
          Account
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-mainBlack sm:text-3xl">
          Profile and data
        </h1>
        <p className="mt-2 text-sm leading-6 text-softGray">
          Manage your personal details, download a copy of your data, or close
          your account.
        </p>
      </header>

      <section className="mt-6 max-w-2xl rounded-3xl border border-border bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-semibold text-mainBlack">Your details</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-softGray">
              Name
            </dt>
            <dd className="mt-1 text-sm font-medium text-mainBlack">
              {session.name}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-softGray">
              Email
            </dt>
            <dd className="mt-1 break-all text-sm font-medium text-mainBlack">
              {session.email}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-softGray">
              Phone
            </dt>
            <dd className="mt-1 text-sm font-medium text-mainBlack">
              {session.phone}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-softGray">
              Business
            </dt>
            <dd className="mt-1 text-sm font-medium text-mainBlack">
              {session.tenantName ?? "Your business"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-softGray">
              Team role
            </dt>
            <dd className="mt-1 text-sm font-medium text-mainBlack">
              {ROLE_LABELS[session.tenantRole]}
            </dd>
          </div>
        </dl>
      </section>

      <section className="mt-4 max-w-2xl rounded-3xl border border-border bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mainGreen/10">
            <ShieldCheck aria-hidden="true" className="size-5 text-mainGreen" />
          </span>
          <div>
            <h2 className="font-semibold text-mainBlack">Your data</h2>
            <p className="mt-1 text-sm leading-6 text-softGray">
              Download a JSON copy of your account, business, products, stock,
              team, and subscription records.
            </p>
            <Button
              className="mt-4 h-11 rounded-full"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate()}
              variant="outline"
            >
              <Download aria-hidden="true" />
              {exportMutation.isPending ? "Preparing…" : "Download my data"}
            </Button>
          </div>
        </div>
      </section>

      <section className="mt-4 max-w-2xl rounded-3xl border border-destructive/20 bg-destructive/5 p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
            <Trash2 aria-hidden="true" className="size-5 text-destructive" />
          </span>
          <div>
            <h2 className="font-semibold text-mainBlack">Delete account</h2>
            <p className="mt-1 text-sm leading-6 text-softGray">
              This permanently removes your account and personal data. Business
              owners must remove other team members first.
            </p>
            <Button
              className="mt-4 h-11 rounded-full"
              onClick={() => setDeleteOpen(true)}
              variant="destructive"
            >
              <Trash2 aria-hidden="true" />
              Delete my account
            </Button>
          </div>
        </div>
      </section>

      <Modal
        description="This cannot be undone. Enter your password and type DELETE to confirm."
        isOpen={deleteOpen}
        setIsOpen={(open) => {
          setDeleteOpen(open);
          if (!open) reset();
        }}
        title="Delete your account?"
      >
        <form className="space-y-4" onSubmit={handleSubmit(onDelete)}>
          <FormBox
            errors={errors.password}
            id="delete-password"
            label="Password"
            name="password"
            placeholder="Enter your password"
            register={register}
            type="password"
          />
          <FormBox
            errors={errors.confirmation}
            id="delete-confirmation"
            label="Type DELETE to confirm"
            name="confirmation"
            placeholder="DELETE"
            register={register}
            type="text"
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              className="h-11 rounded-full"
              onClick={() => setDeleteOpen(false)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <ActionBtn
              className="h-11 rounded-full"
              loading={deleteMutation.isPending}
              text={deleteMutation.isPending ? "Deleting…" : "Delete account"}
              type="submit"
              variant="destructive"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
