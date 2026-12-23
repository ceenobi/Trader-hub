import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { ImagePlus, ListChecks, Sparkles } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { toast } from "sonner";
import type z from "zod";
import ActionBtn from "@/components/ui/actionBtn";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  uploadBusinessLogo,
  useStores,
  useUpdateBusinessProfile,
} from "@/features/stores/api";
import {
  STORE_CATEGORY_LABELS,
  STORE_CATEGORY_OPTIONS,
} from "@/lib/constants";
import { businessProfileFormSchema } from "@/lib/validations";
import { getSessionQuery } from "@/middlewares/auth";
import { getTenantSummaryQuery } from "@/features/tenant/api";
import { useSetAiOrderCapture } from "@/features/ai/api";
import { getDataQualityQuery } from "@/features/data-quality/api";
import type { StoreSummary } from "@/types";

type BusinessProfileFormData = z.infer<typeof businessProfileFormSchema>;

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function BusinessProfileForm({ business }: { business: StoreSummary }) {
  const updateProfile = useUpdateBusinessProfile();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [logo, setLogo] = useState(business.logo);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<BusinessProfileFormData>({
    resolver: zodResolver(businessProfileFormSchema),
    mode: "onChange",
    defaultValues: {
      businessName: business.businessName,
      address: business.address,
      category: business.category,
    },
  });

  // Only clean up object URLs; no state is set here.
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  // Clear the file input after a save or removal (ref reads belong in effects).
  useEffect(() => {
    if (logoFile || !fileInputRef.current) return;
    fileInputRef.current.value = "";
  }, [logoFile]);

  const selectLogo = (file: File | null) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      toast.error("Choose a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("The logo must be 5 MB or smaller.");
      return;
    }
    setLogoFile(file);
    setLogoRemoved(false);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
  };

  const removeLogo = () => {
    setLogoFile(null);
    setPreviewUrl(null);
    setLogoRemoved(true);
  };

  const submit = async (values: BusinessProfileFormData) => {
    try {
      let nextLogo: { url: string; publicId: string } | null | undefined;
      if (logoFile) {
        setUploadingLogo(true);
        nextLogo = await uploadBusinessLogo(logoFile);
        setUploadingLogo(false);
      } else if (logoRemoved) {
        nextLogo = null;
      }

      updateProfile.mutate(
        {
          businessName: values.businessName,
          address: values.address,
          category: values.category,
          ...(nextLogo !== undefined && { logo: nextLogo }),
        },
        {
          onSuccess: (response) => {
            toast.success(response.message);
            if (nextLogo !== undefined) setLogo(nextLogo);
            setLogoFile(null);
            setPreviewUrl(null);
            setLogoRemoved(false);
          },
          onError: (error) => toast.error(error.message),
        },
      );
    } catch (error) {
      setUploadingLogo(false);
      toast.error(
        error instanceof Error ? error.message : "Could not upload the logo.",
      );
    }
  };

  const shownLogoUrl = previewUrl ?? (logoRemoved ? null : logo?.url ?? null);

  return (
    <form className="space-y-5" noValidate onSubmit={handleSubmit(submit)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border-soft bg-surface-subtle">
          {shownLogoUrl ? (
            <img
              alt="Business logo"
              className="size-full object-cover"
              height={80}
              src={shownLogoUrl}
              width={80}
            />
          ) : (
            <ImagePlus aria-hidden="true" className="size-6 text-softGray" />
          )}
        </div>
        <div className="space-y-2">
          <input
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            id="business-logo"
            onChange={(event) =>
              selectLogo(event.currentTarget.files?.[0] ?? null)
            }
            ref={fileInputRef}
            type="file"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              className="h-11 rounded-full"
              onClick={() => fileInputRef.current?.click()}
              type="button"
              variant="outline"
            >
              <ImagePlus aria-hidden="true" />
              Upload logo
            </Button>
            {(logo || logoFile) && !logoRemoved && (
              <Button
                className="h-11 rounded-full text-status-out"
                onClick={removeLogo}
                type="button"
                variant="ghost"
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-micro text-softGray">
            PNG, JPG, or WebP up to 5 MB. Saved when you save the profile.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormBox
          errors={errors.businessName}
          id="business-name"
          label="Business name"
          name="businessName"
          register={register}
          type="text"
        />
        <FormBox
          errors={errors.address}
          id="business-address"
          label="Business address"
          name="address"
          register={register}
          type="text"
        />
      </div>

      <FormBox
        control={control}
        errors={errors.category}
        id="business-categories"
        inputType="multibox"
        label="What do you sell?"
        name="category"
        options={STORE_CATEGORY_OPTIONS}
        register={register}
        type="text"
      />

      <div className="flex justify-end">
        <ActionBtn
          className="h-11 rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90"
          loading={updateProfile.isPending || uploadingLogo}
          text={
            updateProfile.isPending || uploadingLogo
              ? "Saving…"
              : "Save profile"
          }
          type="submit"
        />
      </div>
    </form>
  );
}

function BusinessProfileReadOnly({ business }: { business: StoreSummary }) {
  return (
    <dl className="divide-y divide-border-soft text-body">
      <div className="flex items-start justify-between gap-4 py-2.5">
        <dt className="text-softGray">Business name</dt>
        <dd className="text-right font-medium text-mainBlack">
          {business.businessName}
        </dd>
      </div>
      <div className="flex items-start justify-between gap-4 py-2.5">
        <dt className="shrink-0 text-softGray">Address</dt>
        <dd className="text-right font-medium text-mainBlack">
          {business.address}
        </dd>
      </div>
      <div className="flex items-start justify-between gap-4 py-2.5">
        <dt className="text-softGray">Categories</dt>
        <dd className="text-right font-medium capitalize text-mainBlack">
          {business.category.map((category) => STORE_CATEGORY_LABELS[category] ?? category).join(", ")}
        </dd>
      </div>
      <p className="pt-2.5 text-micro text-softGray">
        Only the business owner can change these details.
      </p>
    </dl>
  );
}

function AiOrderCaptureSettings() {
  const sessionQuery = useQuery(getSessionQuery());
  const tenantQuery = useQuery(getTenantSummaryQuery());
  const toggle = useSetAiOrderCapture();
  const isOwner = sessionQuery.data?.tenantRole === "owner";
  const enabled = Boolean(tenantQuery.data?.body.aiEnabled);

  return (
    <section className="mt-5 space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime-soft text-ink-950">
          <Sparkles aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="text-title font-semibold text-mainBlack">
            AI order capture
          </h2>
          <p className="mt-1 text-body text-softGray">
            Paste a customer&apos;s message on a new invoice and we fill in the
            customer and items for you to check. Nothing is issued without you.
          </p>
        </div>
      </div>

      {tenantQuery.isPending ? (
        <Skeleton className="h-11 w-full rounded-full" />
      ) : isOwner ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body text-mainBlack">
            {enabled ? "On for this business" : "Off for this business"}
          </p>
          <Button
            className="h-11 rounded-full px-5"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate({ enabled: !enabled })}
            type="button"
            variant={enabled ? "outline" : "default"}
          >
            {toggle.isPending ? "Saving…" : enabled ? "Turn off" : "Turn on"}
          </Button>
        </div>
      ) : (
        <p className="text-caption text-softGray">
          Only the business owner can change this setting.
        </p>
      )}

      {toggle.isError && (
        <p className="text-caption text-status-out" role="alert">
          {toggle.error.message}
        </p>
      )}
    </section>
  );
}

function DataQualityCard() {
  const sessionQuery = useQuery(getSessionQuery());
  const role = sessionQuery.data?.tenantRole;
  const canSee = role === "owner" || role === "manager";
  const reportQuery = useQuery({ ...getDataQualityQuery(), enabled: canSee });
  if (!canSee) return null;

  const report = reportQuery.data?.body;
  const groups = [
    ...(report?.customers ?? []).map((group) => ({
      ...group,
      kind: "customer" as const,
    })),
    ...(report?.products ?? []).map((group) => ({
      ...group,
      kind: "product" as const,
    })),
  ];

  return (
    <section className="mt-5 space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime-soft text-ink-950">
          <ListChecks aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="text-title font-semibold text-mainBlack">
            Possible duplicates
          </h2>
          <p className="mt-1 text-body text-softGray">
            Records that look like the same person or product entered twice.
            Nothing is merged automatically - open a record and tidy it up.
          </p>
        </div>
      </div>

      {reportQuery.isPending ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : reportQuery.isError ? (
        <p className="text-caption text-status-out" role="alert">
          Could not run the data check.
        </p>
      ) : groups.length === 0 ? (
        <p className="rounded-xl bg-surface-subtle px-3 py-2 text-caption text-softGray">
          No obvious duplicates found.
        </p>
      ) : (
        <ul className="space-y-3">
          {groups.slice(0, 8).map((group, index) => (
            <li
              className="rounded-xl border border-border-soft p-3"
              key={`${group.kind}-${index}`}
            >
              <p className="text-micro font-semibold uppercase tracking-wide text-softGray">
                {group.kind === "customer" ? "Customers" : "Products"} ·{" "}
                {group.reason === "phone"
                  ? "same phone"
                  : group.reason === "name"
                    ? "same name"
                    : "similar name"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {group.records.map((record) => (
                  <Link
                    className="inline-flex min-h-9 items-center rounded-full border border-border-soft bg-surface-subtle px-3 text-micro font-medium text-mainBlack hover:border-ink-300"
                    key={record.id}
                    to={
                      group.kind === "customer"
                        ? `/dashboard/customers/${record.id}`
                        : `/dashboard/products/${record.id}/${encodeURIComponent(record.name)}`
                    }
                  >
                    {record.name}
                    <span className="ml-1.5 text-softGray">
                      {record.detail}
                    </span>
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {groups.length > 8 && (
        <p className="text-micro text-softGray">
          {groups.length - 8} more group(s). Run the check again after tidying
          these up.
        </p>
      )}
    </section>
  );
}

export default function BusinessProfileSettings() {
  const storesQuery = useStores();
  const sessionQuery = useQuery(getSessionQuery());
  const business = storesQuery.data?.body[0];
  const canEdit = sessionQuery.data?.tenantRole === "owner";

  return (
    <>
      <section className="space-y-4 rounded-2xl border border-border-soft bg-card p-5 sm:p-6">
      <div>
        <h2 className="text-title font-semibold text-mainBlack">
          Business profile
        </h2>
        <p className="mt-1 text-body text-softGray">
          These details appear on your invoices and receipts.
        </p>
      </div>

      {storesQuery.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      ) : storesQuery.isError ? (
        <p className="text-body text-destructive" role="alert">
          Could not load your business details.
        </p>
      ) : !business ? (
        <p className="rounded-2xl border border-dashed border-softGray/40 bg-surface-subtle p-5 text-body text-softGray">
          No business location yet. Add one from Locations to start selling.
        </p>
      ) : canEdit ? (
        <BusinessProfileForm business={business} key={business._id} />
      ) : (
        <BusinessProfileReadOnly business={business} />
      )}
      </section>
      <AiOrderCaptureSettings />
      <DataQualityCard />
    </>
  );
}
