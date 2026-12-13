import type { AppNotification, AppNotificationNavKey } from "@/types";

const pathKeys: Array<[string, AppNotificationNavKey]> = [
  ["/dashboard/products", "products"],
  ["/dashboard/transfers", "transfers"],
  ["/dashboard/invoices", "invoices"],
  ["/dashboard/settings", "settings"],
];

/** The nav destination a path belongs to, if it can carry a badge. */
export const navKeyForPath = (path: string): AppNotificationNavKey | null =>
  pathKeys.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null;

/** Total outstanding items for a nav path (0 when there is nothing to show). */
export const badgeCountForPath = (
  path: string,
  notifications: AppNotification[],
): number => {
  const key = navKeyForPath(path);
  if (!key) return 0;
  return notifications
    .filter((notification) => notification.navKey === key)
    .reduce((total, notification) => total + notification.count, 0);
};
