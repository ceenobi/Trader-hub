import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { API_BASE_URL } from "@/lib/api";
import { formatDate } from "@/lib/utils";

/**
 * The readiness endpoint lives at the API root, not under the versioned path
 * the app uses for data: /api/v1 -> /api/health/ready (the dev proxy strips
 * /api; in production VITE_API_URL is absolute, so take its origin).
 */
const healthUrl = (() => {
  const base = API_BASE_URL.replace(/\/+$/, "");
  if (/^https?:\/\//i.test(base)) return `${new URL(base).origin}/health/ready`;
  return `${base.replace(/\/v1$/, "")}/health/ready`;
})();

type Health = {
  /** The API answered at all. */
  api: boolean;
  /** It answered that MongoDB is connected. */
  database: boolean;
  checkedAt: Date;
};

const checkHealth = async (): Promise<Health> => {
  const checkedAt = new Date();
  try {
    // 503 is an answer, not a failure: it is exactly the "database is down"
    // signal, so do not let axios/fetch throw it away.
    const response = await fetch(healthUrl, { cache: "no-store" });
    const body = (await response.json().catch(() => null)) as {
      database?: string;
    } | null;
    return {
      api: true,
      database: response.ok && body?.database === "connected",
      checkedAt,
    };
  } catch {
    return { api: false, database: false, checkedAt };
  }
};

const DOT = {
  up: "bg-status-healthy",
  down: "bg-status-out",
  unknown: "bg-status-low",
} as const;

function ServiceRow({
  name,
  detail,
  state,
}: {
  name: string;
  detail: string;
  state: keyof typeof DOT;
}) {
  const label =
    state === "up" ? "Operational" : state === "down" ? "Unavailable" : "Unknown";
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-mainBlack">{name}</p>
        <p className="mt-0.5 text-xs text-softGray">{detail}</p>
      </div>
      <span className="flex shrink-0 items-center gap-2 text-xs font-medium text-mainBlack">
        <span
          aria-hidden="true"
          className={`size-2.5 rounded-full ${DOT[state]}`}
        />
        {label}
      </span>
    </div>
  );
}

export default function StatusPage() {
  const healthQuery = useQuery({
    queryKey: ["service-status"],
    queryFn: checkHealth,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const health = healthQuery.data;
  const apiState = healthQuery.isPending
    ? "unknown"
    : health?.api
      ? "up"
      : "down";
  const databaseState = !health?.api
    ? "unknown"
    : health.database
      ? "up"
      : "down";

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="text-sm font-medium text-softGray">Ownashop</p>
      <h1 className="mt-1 text-2xl font-semibold text-mainBlack lg:text-3xl">
        Service status
      </h1>
      <p className="mt-2 text-sm leading-6 text-softGray">
        Checked live from your browser every minute while this page is open. If
        the site itself does not load, that already tells you what this page
        would.
      </p>

      <section className="mt-8 overflow-hidden rounded-2xl border border-border-soft bg-card">
        <div className="divide-y divide-border-soft">
          <ServiceRow
            name="Ownashop API"
            detail="The server that handles your business"
            state={apiState}
          />
          <ServiceRow
            name="Database"
            detail="Where your records are stored"
            state={databaseState}
          />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border-soft bg-background/40 px-4 py-3 sm:px-5">
          <p className="text-xs text-softGray">
            {health ? `Checked ${formatDate(health.checkedAt)}` : "Checking…"}
          </p>
          <Button
            className="h-9 gap-2 rounded-full px-3 text-xs"
            disabled={healthQuery.isFetching}
            onClick={() => void healthQuery.refetch()}
            type="button"
            variant="outline"
          >
            <RefreshCw
              aria-hidden="true"
              className={healthQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"}
            />
            Check again
          </Button>
        </div>
      </section>

      <p className="mt-6 text-sm leading-6 text-softGray">
        Something wrong that this page says is fine? Tell us at{" "}
        <a
          className="font-medium text-mainGreen underline"
          href="mailto:support@ownashop.com"
        >
          support@ownashop.com
        </a>
        .
      </p>
    </div>
  );
}
