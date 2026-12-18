import { QueryClient } from "@tanstack/react-query";
import { createCn } from "cn/config";

// Register Ownashop's custom type-scale utilities so the merger knows
// `text-body` and friends are font sizes, not text colours. Without this,
// a class like `text-body` silently strips the colour from a component
// variant (e.g. Button's `text-primary-foreground`).
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "micro",
            "caption",
            "body",
            "body-lg",
            "title",
            "heading",
            "display",
            "display-lg",
          ],
        },
      ],
    },
  },
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 30,
      refetchOnWindowFocus: true,
      gcTime: 5 * 60 * 1000,
      // One retry: failed lists shouldn't hammer the API 3x by default.
      retry: 1,
    },
  },
});

export const formatNaira = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);

/** Formats an integer kobo amount as NGN, showing kobo only when needed. */
export const formatKobo = (kobo: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: kobo % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(kobo / 100);

/** Nigerian numbers are usually written 0803…; WhatsApp needs the 234 form. */
export const toWhatsAppNumber = (phone: string): string => {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits;
};

export const formatDate = (value?: string | Date) => {
  if (!value) return "Not available";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
};

export const formatDateTime = (value?: string | Date) => {
  if (!value) return "Not available";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
};

export const formatRelativeTime = (value?: string | Date) => {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const sign = diffMs < 0 ? -1 : 1;
  const minutes = Math.round(abs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return formatter.format(sign * minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return formatter.format(sign * hours, "hour");
  const days = Math.round(hours / 24);
  if (days < 30) return formatter.format(sign * days, "day");
  const months = Math.round(days / 30);
  if (months < 12) return formatter.format(sign * months, "month");
  return formatter.format(sign * Math.round(months / 12), "year");
};


export const getTimeOfDay = () => {
  const currentHour = new Date().getHours();

  if (currentHour >= 5 && currentHour < 12) {
    return `Good morning`;
  } else if (currentHour >= 12 && currentHour < 18) {
    return `Good afternoon`;
  } else {
    return `Good evening`;
  }
};
