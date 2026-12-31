import { VERIFICATION_STATUS_LABELS } from "@/lib/kyc";
import { cn } from "@/lib/utils";
import type { VerificationStatus } from "@/types";

const TONE_CLASSES: Record<VerificationStatus, string> = {
  verified: "bg-status-healthy-bg text-status-healthy",
  pending: "bg-brand-soft text-mainGreen dark:bg-lime/15 dark:text-lime",
  manual_review: "bg-status-low-bg text-status-low",
  rejected: "bg-status-out-bg text-status-out",
};

export default function VerificationStatusBadge({
  status,
  className,
}: {
  status: VerificationStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-micro font-semibold",
        TONE_CLASSES[status],
        className,
      )}
    >
      {VERIFICATION_STATUS_LABELS[status]}
    </span>
  );
}
