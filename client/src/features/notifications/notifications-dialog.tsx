import { useState } from "react";
import {
  Bell,
  Box,
  CheckCheck,
  ChevronRight,
  Settings,
  StickyNote,
  Trash2,
  Van,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { AppNotification, NotificationCategory } from "@/types";
import {
  useDismissAllNotifications,
  useDismissNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationInbox,
  useNotificationPreferences,
  useNotifications,
  useUpdateNotificationPreferences,
} from "./api";

const NAV_ICONS: Record<AppNotification["navKey"], LucideIcon> = {
  products: Box,
  transfers: Van,
  invoices: StickyNote,
  settings: Settings,
};

const TONE_CLASSES: Record<AppNotification["tone"], string> = {
  urgent: "bg-status-out-bg text-status-out",
  warning: "bg-status-low-bg text-status-low",
  info: "bg-brand-soft text-mainGreen dark:bg-lime/15 dark:text-lime",
};

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  payments: "Payments and billing",
  transfers: "Stock transfers",
  team: "Team changes",
  stock: "Stock alerts",
  invoices: "Overdue invoices",
  verification: "Identity verification",
};

export default function NotificationsDialog() {
  const [open, setOpen] = useState(false);
  const notificationsQuery = useNotifications();
  const notifications = notificationsQuery.data?.body ?? [];
  const inboxQuery = useNotificationInbox();
  const preferencesQuery = useNotificationPreferences();
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();
  const dismiss = useDismissNotification();
  const dismissAll = useDismissAllNotifications();
  const updatePreferences = useUpdateNotificationPreferences();

  // Pages can overlap when new items arrive between refetches.
  const inboxItems = Array.from(
    new Map(
      (inboxQuery.data?.pages ?? [])
        .flatMap((page) => page.body.items)
        .map((item) => [item._id, item]),
    ).values(),
  );
  const unreadCount = inboxQuery.data?.pages[0]?.body.unreadCount ?? 0;
  const muted = preferencesQuery.data?.body.mutedCategories ?? [];

  const toggleMuted = (category: NotificationCategory) => {
    const next = muted.includes(category)
      ? muted.filter((item) => item !== category)
      : [...muted, category];
    updatePreferences.mutate(next);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            aria-label={
              unreadCount > 0
                ? `Notifications (${unreadCount} unread)`
                : "Notifications"
            }
            className="relative size-11 rounded-full text-softGray hover:text-mainBlack"
            size="icon"
            type="button"
            variant="outline"
          >
            <Bell aria-hidden="true" />
            {(unreadCount > 0 || notifications.length > 0) && (
              <span className="absolute right-2 top-2 size-2 rounded-full bg-status-low ring-2 ring-card" />
            )}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle>Notifications</DialogTitle>
              <DialogDescription>
                What needs your attention, and what happened recently.
              </DialogDescription>
            </div>
            <div className="flex shrink-0 gap-1">
              {unreadCount > 0 && (
                <Button
                  aria-label="Mark all as read"
                  className="size-9 rounded-full"
                  disabled={markAllRead.isPending}
                  onClick={() => markAllRead.mutate()}
                  size="icon"
                  type="button"
                  variant="outline"
                >
                  <CheckCheck aria-hidden="true" />
                </Button>
              )}
              {inboxItems.length > 0 && (
                <Button
                  aria-label="Clear all notifications"
                  className="size-9 rounded-full"
                  disabled={dismissAll.isPending}
                  onClick={() => dismissAll.mutate()}
                  size="icon"
                  type="button"
                  variant="outline"
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-[65vh] space-y-5 overflow-y-auto">
          {notifications.length > 0 && (
            <section aria-labelledby="notifications-attention">
              <h3
                className="px-2 text-xs font-semibold uppercase tracking-wide text-softGray"
                id="notifications-attention"
              >
                Needs attention
              </h3>
              <ul className="mt-1 divide-y divide-border-soft">
                {notifications.map((notification) => {
                  const Icon = NAV_ICONS[notification.navKey];
                  return (
                    <li key={notification.id}>
                      <Link
                        className="flex items-start gap-3 rounded-xl p-2 transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
                        onClick={() => setOpen(false)}
                        to={notification.href}
                      >
                        <span
                          className={cn(
                            "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl",
                            TONE_CLASSES[notification.tone],
                          )}
                        >
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-mainBlack">
                            {notification.title}
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-softGray">
                            {notification.description}
                          </span>
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="mt-2 size-4 shrink-0 text-softGray"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {inboxItems.length > 0 && (
            <section aria-labelledby="notifications-recent">
              <h3
                className="px-2 text-xs font-semibold uppercase tracking-wide text-softGray"
                id="notifications-recent"
              >
                Recent
              </h3>
              <ul className="mt-1 divide-y divide-border-soft">
                {inboxItems.map((item) => (
                  <li className="flex items-start gap-1" key={item._id}>
                    <Link
                      className={cn(
                        "flex min-w-0 flex-1 items-start gap-3 rounded-xl p-2 transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen",
                        !item.read && "bg-brand-soft/40 dark:bg-lime/10",
                      )}
                      onClick={() => {
                        setOpen(false);
                        if (!item.read) markRead.mutate(item._id);
                      }}
                      to={item.href ?? "/dashboard"}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-2 size-2 shrink-0 rounded-full",
                          item.read ? "bg-border-soft" : "bg-primary text-primary-foreground",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-mainBlack">
                          {item.title}
                        </span>
                        {item.message && (
                          <span className="mt-0.5 block text-xs leading-5 text-softGray">
                            {item.message}
                          </span>
                        )}
                        <span className="mt-0.5 block text-micro text-softGray">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </span>
                    </Link>
                    <button
                      aria-label={`Dismiss ${item.title}`}
                      className="mt-1 grid size-8 shrink-0 place-items-center rounded-full text-softGray hover:bg-surface-subtle hover:text-mainBlack focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mainGreen"
                      disabled={dismiss.isPending}
                      onClick={() => dismiss.mutate(item._id)}
                      type="button"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {inboxQuery.hasNextPage && (
                <Button
                  className="mt-2 h-9 w-full rounded-full text-xs"
                  disabled={inboxQuery.isFetchingNextPage}
                  onClick={() => void inboxQuery.fetchNextPage()}
                  type="button"
                  variant="outline"
                >
                  {inboxQuery.isFetchingNextPage ? "Loading…" : "Load more"}
                </Button>
              )}
            </section>
          )}

          {notifications.length === 0 && inboxItems.length === 0 && (
            <p className="rounded-2xl bg-surface-subtle p-4 text-sm text-softGray">
              You’re all caught up.
            </p>
          )}

          <details className="rounded-2xl border border-border-soft p-3">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-softGray">
              Mute notification types
            </summary>
            <ul className="mt-2 space-y-1.5">
              {(Object.keys(CATEGORY_LABELS) as NotificationCategory[]).map(
                (category) => (
                  <li key={category}>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-mainBlack">
                      <input
                        checked={muted.includes(category)}
                        className="size-4 accent-mainGreen"
                        disabled={updatePreferences.isPending}
                        onChange={() => toggleMuted(category)}
                        type="checkbox"
                      />
                      {CATEGORY_LABELS[category]}
                    </label>
                  </li>
                ),
              )}
            </ul>
            <p className="mt-1 text-xs text-softGray">
              Muting hides history and unread counts; it never hides stock or
              overdue warnings on the pages themselves.
            </p>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
}
