import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Crown,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormBox } from "@/components/ui/formbox";
import { FormSelect } from "@/components/ui/form-select";
import RoleBadge from "@/components/ui/role-badge";
import { api } from "@/lib/api";
import { track } from "@/lib/analytics";
import { ROLE_LABELS } from "@/lib/constants";
import {
  teamInviteFormSchema,
  teamMemberAccessSchema,
} from "@/lib/validations";
import { queryClient } from "@/lib/utils";
import { getSessionQuery } from "@/middlewares/auth";
import { useStores } from "@/features/stores/api";
import type {
  CreateTenantInviteRequest,
  CreateTenantInviteResponse,
  TenantInvite,
  TenantInvitesResponse,
  TenantMember,
  TenantMembersResponse,
  UpdateTenantMemberRequest,
} from "@/types";

type InviteFormData = z.infer<typeof teamInviteFormSchema>;

const formatDate = (value?: string) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

const locationSummary = (
  role: TenantMember["tenantRole"],
  storeIds: string[],
  storeNames: string[],
) => {
  if (role === "owner") return "All locations";
  if (storeNames.length > 0) return storeNames.join(", ");
  if (storeIds.length > 0) return `${storeIds.length} locations`;
  return "No locations assigned";
};

function LocationPicker({
  stores,
  selected,
  onChange,
  disabled = false,
}: {
  stores: Array<{ _id: string; store: { location: string } }>;
  selected: string[];
  onChange: (storeIds: string[]) => void;
  disabled?: boolean;
}) {
  const toggle = (storeId: string) => {
    onChange(
      selected.includes(storeId)
        ? selected.filter((id) => id !== storeId)
        : [...selected, storeId],
    );
  };

  return (
    <div className="flex flex-wrap gap-2">
      {stores.map((store) => {
        const isSelected = selected.includes(store._id);
        return (
          <button
            key={store._id}
            type="button"
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => toggle(store._id)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-60 ${
              isSelected
                ? "border-mainGreen bg-mainGreen/10 text-mainGreen"
                : "border-border-soft bg-card text-mainBlack hover:bg-surface-subtle"
            }`}
          >
            {isSelected && <Check aria-hidden="true" className="size-3.5" />}
            <MapPin aria-hidden="true" className="size-3.5" />
            {store.store.location}
          </button>
        );
      })}
    </div>
  );
}

function MemberRow({
  member,
  isOwner,
  canManage,
  canEditAccess,
  onRoleChange,
  onEditAccess,
  onRemove,
  isUpdating,
}: {
  member: TenantMember;
  isOwner: boolean;
  canManage: boolean;
  canEditAccess: boolean;
  onRoleChange: (role: "manager" | "staff") => void;
  onEditAccess: () => void;
  onRemove: () => void;
  isUpdating: boolean;
}) {
  return (
    <li className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mainGreen/10 text-sm font-bold text-mainGreen">
          {initials(member.name) || <Users className="size-4" />}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-mainBlack">
            {member.name}
            {member.isSelf && (
              <span className="ml-2 text-xs font-medium text-softGray">
                (you)
              </span>
            )}
          </p>
          <p className="truncate text-sm text-softGray">{member.email}</p>
          <p className="mt-1 flex items-start gap-1 text-xs text-softGray">
            <MapPin aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            <span className="min-w-0 break-words">
              {locationSummary(
                member.tenantRole,
                member.storeIds ?? [],
                member.storeNames ?? [],
              )}
            </span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
        {isOwner && member.tenantRole !== "owner" && !member.isSelf ? (
          <FormSelect
            options={[
              { id: "manager", name: "Manager" },
              { id: "staff", name: "Staff" },
            ]}
            value={member.tenantRole}
            onValueChange={(value) => {
              if (value === "manager" || value === "staff") {
                onRoleChange(value);
              }
            }}
            disabled={isUpdating}
            className="h-9 w-32 py-0"
          />
        ) : (
          <RoleBadge role={member.tenantRole} />
        )}

        {canEditAccess && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUpdating}
            onClick={onEditAccess}
            aria-label={`Edit locations for ${member.name}`}
          >
            <Pencil aria-hidden="true" />
            <span className="hidden sm:inline">Locations</span>
          </Button>
        )}

        {canManage && member.tenantRole !== "owner" && !member.isSelf && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isUpdating}
            onClick={onRemove}
            aria-label={`Remove ${member.name}`}
          >
            <Trash2 aria-hidden="true" />
            <span className="hidden sm:inline">Remove</span>
          </Button>
        )}
      </div>
    </li>
  );
}

function InviteRow({
  invite,
  onRevoke,
  isRevoking,
}: {
  invite: TenantInvite;
  onRevoke: () => void;
  isRevoking: boolean;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate font-semibold text-mainBlack">{invite.email}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-softGray">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck aria-hidden="true" className="size-3" />
            {ROLE_LABELS[invite.role]}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin aria-hidden="true" className="size-3" />
            {invite.storeNames?.length
              ? invite.storeNames.join(", ")
              : "Locations unavailable"}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock aria-hidden="true" className="size-3" />
            Expires {formatDate(invite.expiresAt)}
          </span>
          <span>Invited by {invite.invitedByName}</span>
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isRevoking}
        onClick={onRevoke}
      >
        {isRevoking ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <Trash2 aria-hidden="true" />
        )}
        Revoke
      </Button>
    </li>
  );
}

export default function TeamPage() {
  const [pendingRemoval, setPendingRemoval] = useState<TenantMember | null>(
    null,
  );
  const [editingMember, setEditingMember] = useState<TenantMember | null>(null);
  const [accessStoreIds, setAccessStoreIds] = useState<string[]>([]);
  const [accessError, setAccessError] = useState("");
  const sessionQuery = useQuery(getSessionQuery());
  const session = sessionQuery.data;
  const canManage =
    session?.tenantRole === "owner" || session?.tenantRole === "manager";
  const isOwner = session?.tenantRole === "owner";
  // A manager may only remove staff whose locations are all inside their own
  // scope (the server enforces the same rule).
  const canRemoveMember = (member: TenantMember) => {
    if (isOwner) return true;
    if (!canManage) return false;
    const managerStoreIds = session?.storeIds;
    if (!managerStoreIds) return false;
    return (
      member.storeIds.length > 0 &&
      member.storeIds.every((id) => managerStoreIds.includes(id))
    );
  };
  const storesQuery = useStores();
  const stores = storesQuery.data?.body ?? [];

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteFormData>({
    resolver: zodResolver(teamInviteFormSchema),
    defaultValues: { email: "", role: "staff", storeIds: [] },
    mode: "onChange",
  });

  const membersQuery = useQuery({
    queryKey: ["tenant-members"],
    queryFn: () =>
      api.get<TenantMembersResponse["body"]>("/tenant/members"),
    enabled: canManage,
  });

  const invitesQuery = useQuery({
    queryKey: ["tenant-invites"],
    queryFn: () =>
      api.get<TenantInvitesResponse["body"]>("/tenant/invites"),
    enabled: canManage,
  });

  const inviteMutation = useMutation({
    mutationFn: (values: InviteFormData) =>
      api.post<CreateTenantInviteResponse["body"]>(
        "/tenant/invites",
        values satisfies CreateTenantInviteRequest,
      ),
    onSuccess: (response) => {
      toast.success(response.message);
      reset({ email: "", role: "staff", storeIds: [] });
      track("invite_sent", { role: response.body?.role ?? "staff" });
      void queryClient.invalidateQueries({ queryKey: ["tenant-invites"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const roleMutation = useMutation({
    mutationFn: ({
      userId,
      role,
    }: {
      userId: string;
      role: "manager" | "staff";
    }) => {
      const payload: UpdateTenantMemberRequest = { role };
      return api.patch(
        `/tenant/members/${encodeURIComponent(userId)}`,
        payload,
      );
    },
    onSuccess: (response) => {
      toast.success(response.message);
      void queryClient.invalidateQueries({ queryKey: ["tenant-members"] });
      void queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const accessMutation = useMutation({
    mutationFn: ({
      userId,
      storeIds,
    }: {
      userId: string;
      storeIds: string[];
    }) => {
      const payload: UpdateTenantMemberRequest = { storeIds };
      return api.patch(
        `/tenant/members/${encodeURIComponent(userId)}`,
        payload,
      );
    },
    onSuccess: (response) => {
      toast.success(response.message);
      setEditingMember(null);
      void queryClient.invalidateQueries({ queryKey: ["tenant-members"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) =>
      api.delete(`/tenant/members/${encodeURIComponent(userId)}`),
    onSuccess: (response) => {
      toast.success(response.message);
      setPendingRemoval(null);
      void queryClient.invalidateQueries({ queryKey: ["tenant-members"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (inviteId: string) =>
      api.delete(`/tenant/invites/${encodeURIComponent(inviteId)}`),
    onSuccess: (response) => {
      toast.success(response.message);
      void queryClient.invalidateQueries({ queryKey: ["tenant-invites"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const openAccessEditor = (member: TenantMember) => {
    setEditingMember(member);
    setAccessStoreIds(member.storeIds ?? []);
    setAccessError("");
  };

  const saveAccess = () => {
    if (!editingMember) return;
    const parsed = teamMemberAccessSchema.safeParse({
      storeIds: accessStoreIds,
    });
    if (!parsed.success) {
      setAccessError(
        parsed.error.issues[0]?.message ?? "Choose at least one location",
      );
      return;
    }
    setAccessError("");
    accessMutation.mutate({
      userId: editingMember._id,
      storeIds: parsed.data.storeIds,
    });
  };

  const members = membersQuery.data?.body ?? [];
  const invites = invitesQuery.data?.body ?? [];
  const hasStores = stores.length > 0;

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8">
      <Link
        to="/dashboard"
        className="inline-flex items-center gap-1 text-sm font-semibold text-mainGreen hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Back to dashboard
      </Link>

      <header className="mt-4">
        <h1 className="text-3xl font-bold text-mainBlack sm:text-4xl">
          Your team
        </h1>
        <p className="mt-1 text-softGray">
          {session?.tenantName
            ? `People with access to ${session.tenantName}.`
            : "People with access to your business."}
        </p>
      </header>

      {sessionQuery.isPending ? (
        <div className="mt-10 flex items-center gap-2 text-softGray">
          <Loader2 className="animate-spin text-mainGreen" aria-hidden="true" />
          Loading your team…
        </div>
      ) : !canManage ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-semibold text-mainBlack">Team management</h2>
          <p className="mt-2 text-sm leading-6 text-softGray">
            You’re signed in as a {ROLE_LABELS[session?.tenantRole ?? "staff"]}.
            Only the business owner and managers can invite or manage team
            members.
          </p>
        </div>
      ) : (
        <>
          <section className="mt-8 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mainGreen/10">
                <UserPlus aria-hidden="true" className="size-5 text-mainGreen" />
              </span>
              <div>
                <h2 className="font-semibold text-mainBlack">
                  Invite a teammate
                </h2>
                <p className="mt-1 text-sm text-softGray">
                  They’ll get an email with a link to join your business and
                  access only the locations you choose.
                </p>
              </div>
            </div>

            <form
              className="mt-5 space-y-4"
              noValidate
              onSubmit={handleSubmit((values) => inviteMutation.mutate(values))}
            >
              <div className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-start">
                <FormBox
                  label="Email address"
                  type="email"
                  placeholder="teammate@example.com"
                  id="invite-email"
                  register={register}
                  errors={errors.email}
                  name="email"
                />
                <FormBox
                  label="Role"
                  type="select"
                  placeholder="Choose a role"
                  id="invite-role"
                  register={register}
                  errors={errors.role}
                  name="role"
                  inputType="select"
                  control={control}
                  options={
                    isOwner
                      ? [
                          { id: "staff", name: "Staff" },
                          { id: "manager", name: "Manager" },
                        ]
                      : [{ id: "staff", name: "Staff" }]
                  }
                />
                {/* Top-aligned row: the spacer keeps the button on the input line
                    while an error message under a field only grows that column. */}
                <div className="flex flex-col gap-3">
                  <span
                    aria-hidden="true"
                    className="hidden text-sm font-medium leading-snug sm:block"
                  >
                    &nbsp;
                  </span>
                  <Button
                    type="submit"
                    className="h-12 rounded-full bg-primary text-primary-foreground text-base hover:bg-primary/90"
                    disabled={inviteMutation.isPending || !hasStores}
                  >
                    {inviteMutation.isPending ? (
                      <Loader2 aria-hidden="true" className="animate-spin" />
                    ) : (
                      <Mail aria-hidden="true" />
                    )}
                    {inviteMutation.isPending ? "Sending…" : "Send invite"}
                  </Button>
                </div>
              </div>

              <Controller
                control={control}
                name="storeIds"
                render={({ field }) => (
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-mainBlack">
                      Locations
                    </legend>
                    {storesQuery.isPending ? (
                      <p className="text-sm text-softGray">
                        Loading locations…
                      </p>
                    ) : storesQuery.isError ? (
                      <p className="text-sm text-destructive" role="alert">
                        Could not load your locations. Refresh and try again.
                      </p>
                    ) : hasStores ? (
                      <LocationPicker
                        stores={stores}
                        selected={field.value ?? []}
                        onChange={field.onChange}
                        disabled={inviteMutation.isPending}
                      />
                    ) : (
                      <p className="text-sm text-softGray">
                        Add a location before inviting teammates.
                      </p>
                    )}
                    {errors.storeIds && (
                      <p className="mt-1.5 text-sm text-destructive" role="alert">
                        {errors.storeIds.message ??
                          "Choose at least one location"}
                      </p>
                    )}
                  </fieldset>
                )}
              />
            </form>
          </section>

          <section className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-mainBlack">Members</h2>
                <p className="mt-1 text-sm text-softGray">
                  {members.length} active{" "}
                  {members.length === 1 ? "member" : "members"}
                </p>
              </div>
              {membersQuery.isFetching && (
                <Loader2
                  aria-label="Refreshing members"
                  className="size-4 animate-spin text-mainGreen"
                />
              )}
            </div>

            {membersQuery.isPending ? (
              <p className="mt-6 text-sm text-softGray">Loading members…</p>
            ) : membersQuery.isError ? (
              <div className="mt-6 rounded-2xl bg-destructive/10 p-4">
                <p className="text-sm text-destructive">
                  {membersQuery.error.message}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => void membersQuery.refetch()}
                >
                  Try again
                </Button>
              </div>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {members.map((member) => (
                  <MemberRow
                    key={member._id}
                    member={member}
                    isOwner={isOwner}
                    canManage={canRemoveMember(member)}
                    canEditAccess={
                      isOwner &&
                      member.tenantRole !== "owner" &&
                      !member.isSelf
                    }
                    isUpdating={
                      (roleMutation.isPending &&
                        roleMutation.variables?.userId === member._id) ||
                      (accessMutation.isPending &&
                        accessMutation.variables?.userId === member._id) ||
                      (removeMutation.isPending &&
                        removeMutation.variables === member._id)
                    }
                    onRoleChange={(role) =>
                      roleMutation.mutate({ userId: member._id, role })
                    }
                    onEditAccess={() => openAccessEditor(member)}
                    onRemove={() => setPendingRemoval(member)}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div>
              <h2 className="font-semibold text-mainBlack">
                Pending invitations
              </h2>
              <p className="mt-1 text-sm text-softGray">
                Invitations expire after 7 days.
              </p>
            </div>

            {invitesQuery.isPending ? (
              <p className="mt-6 text-sm text-softGray">
                Loading invitations…
              </p>
            ) : invitesQuery.isError ? (
              <div className="mt-6 rounded-2xl bg-destructive/10 p-4">
                <p className="text-sm text-destructive">
                  {invitesQuery.error.message}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => void invitesQuery.refetch()}
                >
                  Try again
                </Button>
              </div>
            ) : invites.length === 0 ? (
              <p className="mt-6 rounded-2xl bg-muted/50 p-4 text-sm text-softGray">
                No pending invitations.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {invites.map((invite) => (
                  <InviteRow
                    key={invite._id}
                    invite={invite}
                    isRevoking={
                      revokeMutation.isPending &&
                      revokeMutation.variables === invite._id
                    }
                    onRevoke={() => revokeMutation.mutate(invite._id)}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <details className="group mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold text-mainBlack">
              What each role can do
            </span>
            <span className="mt-1 block text-sm text-softGray">
              The server enforces these; the app only hides controls you
              couldn’t use.
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-5 shrink-0 text-softGray transition-transform group-open:rotate-180"
          />
        </summary>
        <dl className="mt-4 space-y-3 border-t border-border-soft pt-4">
          <div>
            <dt className="flex items-center gap-2 text-sm font-semibold text-mainBlack">
              <Crown aria-hidden="true" className="size-4 text-status-low" />
              Owner
            </dt>
            <dd className="mt-0.5 pl-6 text-sm leading-6 text-softGray">
              Everything a manager can do, plus billing and subscription,
              business profile, payout account, adding or archiving locations,
              choosing the default location, inviting managers, and changing
              anyone’s role or locations. Only one owner exists per business.
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-sm font-semibold text-mainBlack">
              <ShieldCheck aria-hidden="true" className="size-4 text-mainGreen" />
              Manager
            </dt>
            <dd className="mt-0.5 pl-6 text-sm leading-6 text-softGray">
              Manages the locations they’re assigned: editing location details,
              products, invoices, stock transfers, purchase orders and reports.
              They can invite and remove staff within those locations, but
              cannot see or change other locations.
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-sm font-semibold text-mainBlack">
              <Users aria-hidden="true" className="size-4 text-softGray" />
              Staff
            </dt>
            <dd className="mt-0.5 pl-6 text-sm leading-6 text-softGray">
              Run the shop day to day at their assigned locations: create
              invoices and record payments, adjust or count stock, move stock
              between locations, and manage customers. Product prices and
              costs are read-only for staff.
            </dd>
          </div>
        </dl>
      </details>

      {editingMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-access-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl">
            <h2
              id="edit-access-title"
              className="text-lg font-bold text-mainBlack"
            >
              Locations for {editingMember.name}
            </h2>
            <p className="mt-2 text-sm leading-6 text-softGray">
              They’ll only see and work with data from the locations you pick.
            </p>
            <div className="mt-4">
              {storesQuery.isPending ? (
                <p className="text-sm text-softGray">Loading locations…</p>
              ) : hasStores ? (
                <LocationPicker
                  stores={stores}
                  selected={accessStoreIds}
                  onChange={(next) => {
                    setAccessStoreIds(next);
                    setAccessError("");
                  }}
                  disabled={accessMutation.isPending}
                />
              ) : (
                <p className="text-sm text-softGray">
                  Add a location before assigning teammates.
                </p>
              )}
              {accessError && (
                <p className="mt-2 text-sm text-destructive" role="alert">
                  {accessError}
                </p>
              )}
            </div>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                className="h-11 rounded-full"
                disabled={accessMutation.isPending}
                onClick={() => setEditingMember(null)}
              >
                Cancel
              </Button>
              <Button
                className="h-11 rounded-full"
                disabled={accessMutation.isPending}
                onClick={saveAccess}
              >
                {accessMutation.isPending ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Check aria-hidden="true" />
                )}
                {accessMutation.isPending ? "Saving…" : "Save locations"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingRemoval && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-member-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl">
            <h2
              id="remove-member-title"
              className="text-lg font-bold text-mainBlack"
            >
              Remove {pendingRemoval.name}?
            </h2>
            <p className="mt-2 text-sm leading-6 text-softGray">
              They will lose access to {session?.tenantName ?? "this business"}{" "}
              immediately. You can invite them again later.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                className="h-11 rounded-full"
                disabled={removeMutation.isPending}
                onClick={() => setPendingRemoval(null)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="h-11 rounded-full"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(pendingRemoval._id)}
              >
                {removeMutation.isPending ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Trash2 aria-hidden="true" />
                )}
                {removeMutation.isPending ? "Removing…" : "Remove member"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
