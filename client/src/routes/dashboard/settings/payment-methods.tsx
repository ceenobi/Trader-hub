import { useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, CreditCard, Info, Landmark, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type z from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { Skeleton } from "@/components/ui/skeleton";
import { getTenantSummaryQuery } from "@/features/tenant/api";
import { api } from "@/lib/api";
import { SUPPORT_EMAIL } from "@/lib/constants";
import { queryClient } from "@/lib/utils";
import { payoutAccountFormSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import type { TenantBanksResponse } from "@/types";

type PayoutAccountFormData = z.infer<typeof payoutAccountFormSchema>;

export default function PaymentMethodsSettings() {
  const tenantQuery = useQuery(getTenantSummaryQuery());
  const tenantSummary = tenantQuery.data?.body;
  const sessionQuery = useQuery(getSessionQuery());
  const isOwner = sessionQuery.data?.tenantRole === "owner";
  const payoutAccount = tenantSummary?.payoutAccount ?? null;
  const banksQuery = useQuery({
    queryKey: ["paystack-banks"],
    queryFn: () => api.get<TenantBanksResponse["body"]>("/tenant/banks"),
    enabled: isOwner,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const banks = banksQuery.data?.body ?? [];
  const bankOptions = [
    ...new Map(banks.map((bank) => [bank.code, bank])).values(),
  ].map((bank) => ({
    name: bank.name,
    id: bank.code,
  }));

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PayoutAccountFormData>({
    resolver: zodResolver(payoutAccountFormSchema),
    mode: "onChange",
    defaultValues: { bankCode: "", accountNumber: "" },
  });

  const savePayoutAccount = async (values: PayoutAccountFormData) => {
    const bank = banks.find((entry) => entry.code === values.bankCode);
    if (!bank) {
      toast.error("Choose a bank.");
      return;
    }
    try {
      const response = await api.patch("/tenant/payout-account", {
        bankName: bank.name,
        bankCode: bank.code,
        accountNumber: values.accountNumber,
      });
      toast.success(response.message);
      await queryClient.invalidateQueries({ queryKey: ["tenant-summary"] });
      reset();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the account.",
      );
    }
  };

  const removePayoutAccount = async () => {
    try {
      const response = await api.delete("/tenant/payout-account");
      toast.success(response.message);
      await queryClient.invalidateQueries({ queryKey: ["tenant-summary"] });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not remove the account.",
      );
    }
  };

  return (
    <div className="space-y-6">
      {tenantSummary?.paymentsSuspended && (
        <Alert
          className="border-status-out/25 bg-status-out/5 text-warm-ink dark:bg-status-out/10"
          role="status"
        >
          <AlertTriangle aria-hidden="true" className="text-status-out" />
          <AlertTitle>Online payments are paused</AlertTitle>
          <AlertDescription className="text-warm-ink/80">
            {tenantSummary.paymentsSuspendedReason
              ? `You reached ${tenantSummary.paymentsSuspendedReason}, so card and Paystack transfer checkout is switched off on your bills.`
              : "Card and Paystack transfer checkout is switched off on your bills."}{" "}
            Bank transfer still works and customers can keep paying you that way,
            and none of your records were changed. Email{" "}
            <a
              className="font-semibold underline"
              href={`mailto:${SUPPORT_EMAIL}?subject=Ownashop%20support%20-%20paused%20payments`}
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            to have it reviewed.
          </AlertDescription>
        </Alert>
      )}

      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div>
          <h2 className="font-semibold text-mainBlack">
            Bank account for transfers
          </h2>
          <p className="mt-1 text-body text-softGray">
            Customers see this on their bill and can transfer directly. You
            confirm the payment yourself once it lands.
          </p>
        </div>

        {tenantQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
        ) : payoutAccount ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-soft bg-surface-subtle px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-mainBlack">
                {payoutAccount.bankName} · {payoutAccount.accountNumber}
              </p>
              <p className="truncate text-micro text-softGray">
                {payoutAccount.accountName}
              </p>
            </div>
            {isOwner && (
              <Button
                className="h-9 rounded-full text-status-out"
                onClick={() => void removePayoutAccount()}
                type="button"
                variant="ghost"
              >
                <Trash2 aria-hidden="true" />
                Remove
              </Button>
            )}
          </div>
        ) : (
          <p className="rounded-2xl bg-surface-subtle px-4 py-3 text-body text-softGray">
            No bank account set yet.
            {!isOwner && " Ask the business owner to add one."}
          </p>
        )}

        {isOwner && (
          <form
            className="space-y-4 border-t border-border-soft pt-4"
            noValidate
            onSubmit={handleSubmit(savePayoutAccount, () =>
              toast.error("Choose a bank and a 10-digit account number."),
            )}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormBox
                control={control}
                errors={errors.bankCode}
                id="payout-bank"
                inputType="select"
                label="Bank"
                name="bankCode"
                options={bankOptions}
                placeholder={
                  banksQuery.isPending ? "Loading banks…" : "Choose your bank"
                }
                register={register}
                type="select"
              />
              <FormBox
                errors={errors.accountNumber}
                id="payout-account-number"
                label="Account number"
                name="accountNumber"
                placeholder="10 digits"
                register={register}
                type="text"
              />
            </div>
            {banksQuery.isError && (
              <p className="text-body text-destructive" role="alert">
                Could not load the bank list.{" "}
                <button
                  className="font-medium underline"
                  onClick={() => void banksQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </p>
            )}
            <p className="text-micro text-softGray">
              The account name is verified with Paystack when you save.
              Double-check the bank and number - customers will pay into this
              account.
            </p>
            <div className="flex justify-end">
              <ActionBtn
                className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
                loading={isSubmitting}
                text={isSubmitting ? "Saving…" : "Save account"}
                type="submit"
              />
            </div>
          </form>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
        <div>
          <h2 className="font-semibold text-mainBlack">Online payments</h2>
          <p className="mt-1 text-body text-softGray">
            How your customers pay you, and where the money goes.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-border-soft p-4">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-mainGreen dark:bg-mainGreen/15 dark:text-brand-soft">
              <CreditCard aria-hidden="true" className="size-5" />
            </span>
            <h3 className="font-semibold text-mainBlack">Card payments</h3>
            <p className="text-body leading-6 text-softGray">
              Customers pay by card on the secure Paystack checkout. Ownashop
              never stores card numbers - only the payment reference and
              amount.
            </p>
          </div>
          <div className="space-y-2 rounded-2xl border border-border-soft p-4">
            <span className="grid size-10 place-items-center rounded-xl bg-surface-warm text-warm-ink dark:bg-warm-ink/10">
              <Landmark aria-hidden="true" className="size-5" />
            </span>
            <h3 className="font-semibold text-mainBlack">Paystack transfers</h3>
            <p className="text-body leading-6 text-softGray">
              Transfers through the checkout are confirmed automatically by
              Paystack, so a screenshot is never needed.
            </p>
          </div>
        </div>

        <Alert className="border-mainGreen/20 bg-brand-soft text-brand-forest dark:border-mainGreen/25 dark:bg-mainGreen/10 dark:text-brand-soft">
          <Info aria-hidden="true" />
          <AlertTitle>Where payouts go</AlertTitle>
          <AlertDescription className="text-brand-forest/80 dark:text-brand-soft/80">
            Paystack payouts settle to the bank account on your Paystack
            profile; update that in the Paystack dashboard. The account above is
            the one customers see on their bill.
          </AlertDescription>
        </Alert>
      </section>
    </div>
  );
}
