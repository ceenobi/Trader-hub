import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/utils";
import type {
  NotificationCategory,
  NotificationInboxResponse,
  NotificationListResponse,
  NotificationPreferencesResponse,
} from "@/types";

/**
 * Notifications are derived from business state on the server (stock,
 * transfers, overdue invoices, billing), so a short stale time keeps badges
 * honest without refetching on every keystroke.
 */
export const getNotificationsQuery = () =>
  queryOptions({
    queryKey: ["notifications"],
    queryFn: () =>
      api.get<NotificationListResponse["body"]>("/notifications"),
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
  });

export const useNotifications = () => useQuery(getNotificationsQuery());

export const useNotificationInbox = () =>
  useInfiniteQuery({
    queryKey: ["notifications", "inbox"],
    queryFn: ({ pageParam }) =>
      api.get<NotificationInboxResponse["body"]>(
        `/notifications/inbox?page=${pageParam}&limit=20`,
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const { page, totalPages } = lastPage.body.pagination;
      return page < totalPages ? page + 1 : undefined;
    },
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

export const getNotificationPreferencesQuery = () =>
  queryOptions({
    queryKey: ["notifications", "preferences"],
    queryFn: () =>
      api.get<NotificationPreferencesResponse["body"]>(
        "/notifications/preferences",
      ),
    staleTime: 5 * 60 * 1000,
  });

export const useNotificationPreferences = () =>
  useQuery(getNotificationPreferencesQuery());

const invalidateNotifications = () => {
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
};

export const useMarkNotificationRead = () =>
  useMutation({
    mutationFn: (notificationId: string) =>
      api.patch<Record<string, never>>(
        `/notifications/${encodeURIComponent(notificationId)}/read`,
        {},
      ),
    onSuccess: invalidateNotifications,
  });

export const useMarkAllNotificationsRead = () =>
  useMutation({
    mutationFn: () =>
      api.patch<{ updated: number }>("/notifications/read-all", {}),
    onSuccess: invalidateNotifications,
  });

export const useDismissNotification = () =>
  useMutation({
    mutationFn: (notificationId: string) =>
      api.delete<Record<string, never>>(
        `/notifications/${encodeURIComponent(notificationId)}`,
      ),
    onSuccess: invalidateNotifications,
  });

export const useDismissAllNotifications = () =>
  useMutation({
    mutationFn: () =>
      api.post<{ updated: number }>("/notifications/dismiss-all", {}),
    onSuccess: invalidateNotifications,
  });

export const useUpdateNotificationPreferences = () =>
  useMutation({
    mutationFn: (mutedCategories: NotificationCategory[]) =>
      api.patch<{ mutedCategories: NotificationCategory[] }>(
        "/notifications/preferences",
        { mutedCategories },
      ),
    onSuccess: invalidateNotifications,
  });
