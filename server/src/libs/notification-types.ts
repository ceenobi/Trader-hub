/** Groups of stored notification types the UI lets a user mute. */
export const NOTIFICATION_CATEGORIES = [
  "payments",
  "transfers",
  "team",
  "stock",
  "invoices",
  "verification",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_TYPES: Record<NotificationCategory, string[]> = {
  payments: [
    "payment_received",
    "subscription_payment",
    "subscription_payment_failed",
    "chargeback_opened",
    "chargeback_lost",
    "chargeback_won",
    "payments_suspended",
  ],
  transfers: [
    "transfer_dispatched",
    "transfer_received",
    "transfer_cancelled",
    "transfer_overdue",
  ],
  team: ["member_joined"],
  stock: ["low_stock", "purchase_order_overdue"],
  invoices: ["invoice_overdue"],
  verification: [
    "verification_warning",
    "verification_approved",
    "verification_rejected",
    "verification_in_review",
  ],
};

/** Every type a notification can have, for validation and docs. */
export const ALL_NOTIFICATION_TYPES = Object.values(NOTIFICATION_TYPES).flat();

/** The category a stored type belongs to, if it is known. */
export const categoryForType = (
  type: string,
): NotificationCategory | undefined =>
  NOTIFICATION_CATEGORIES.find((category) =>
    NOTIFICATION_TYPES[category].includes(type),
  );

/** Expands muted categories into the type list used by inbox filters. */
export const typesForCategories = (categories: string[]): string[] =>
  categories.flatMap((category) =>
    NOTIFICATION_CATEGORIES.includes(category as NotificationCategory)
      ? NOTIFICATION_TYPES[category as NotificationCategory]
      : [],
  );
