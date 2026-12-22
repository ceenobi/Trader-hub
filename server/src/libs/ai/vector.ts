import { env } from "../../config/keys.js";
import logger from "../../config/logger.js";

/**
 * Minimal Upstash Vector REST client.
 *
 * The index stores text and lets Upstash embed it (`/upsert-data` and
 * `/query-data`), so the app never holds a second embedding model. The index is
 * a rebuildable cache of the catalogue: every caller must tolerate it being
 * unset, slow or wrong and fall back to MongoDB.
 */
export type VectorMatch = {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
};

export type VectorRecord = {
  id: string;
  data: string;
  metadata?: Record<string, unknown>;
};

export type VectorIndex = {
  upsert(namespace: string, vectors: VectorRecord[]): Promise<void>;
  query(namespace: string, data: string, topK: number): Promise<VectorMatch[]>;
  deleteIds(namespace: string, ids: string[]): Promise<void>;
  deleteNamespace(namespace: string): Promise<void>;
};

export class VectorIndexError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "VectorIndexError";
    this.status = status;
  }
}

/** Optional like the Redis cache: absent credentials simply disable matching. */
export const isVectorConfigured = (): boolean =>
  Boolean(
    env.UPSTASH_VECTOR_REST_URL && env.UPSTASH_VECTOR_REST_TOKEN,
  );

/** One namespace per tenant, so a query cannot cross tenants and deletion is one call. */
export const tenantVectorNamespace = (tenantId: string): string =>
  `tenant-${tenantId}`;

/**
 * The REST responses wrap rows differently across endpoints/versions, so accept
 * either a bare array or a `{ result: [...] }` envelope.
 */
const readRows = (payload: unknown): VectorMatch[] => {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { result?: unknown })?.result)
      ? (payload as { result: unknown[] }).result
      : [];
  return rows.flatMap((row) => {
    const entry = row as {
      id?: unknown;
      score?: unknown;
      metadata?: unknown;
    };
    if (typeof entry.id !== "string") return [];
    return [
      {
        id: entry.id,
        score: typeof entry.score === "number" ? entry.score : 0,
        ...(entry.metadata && typeof entry.metadata === "object"
          ? { metadata: entry.metadata as Record<string, unknown> }
          : {}),
      },
    ];
  });
};

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export const createUpstashVectorIndex = ({
  fetchImpl = fetch,
  url = env.UPSTASH_VECTOR_REST_URL,
  token = env.UPSTASH_VECTOR_REST_TOKEN,
}: {
  fetchImpl?: FetchLike;
  url?: string;
  token?: string;
} = {}): VectorIndex => {
  const endpoint = (url ?? "").replace(/\/$/, "");

  const send = async (
    method: "POST" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<unknown> => {
    if (!endpoint || !token) {
      throw new VectorIndexError("Vector index is not configured", 503);
    }
    const response = await fetchImpl(`${endpoint}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new VectorIndexError(
        `Vector index answered ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
        response.status,
      );
    }
    return response.json();
  };

  return {
    async upsert(namespace, vectors) {
      if (vectors.length === 0) return;
      await send(
        "POST",
        `/upsert-data/${encodeURIComponent(namespace)}`,
        vectors,
      );
    },

    async query(namespace, data, topK) {
      const payload = await send(
        "POST",
        `/query-data/${encodeURIComponent(namespace)}`,
        { data, topK, includeMetadata: true },
      );
      return readRows(payload);
    },

    async deleteIds(namespace, ids) {
      if (ids.length === 0) return;
      await send("DELETE", `/delete/${encodeURIComponent(namespace)}`, { ids });
    },

    async deleteNamespace(namespace) {
      try {
        await send(
          "DELETE",
          `/delete-namespace/${encodeURIComponent(namespace)}`,
        );
      } catch (error) {
        // A namespace that never existed is already in the desired state.
        if (error instanceof VectorIndexError && error.status === 404) {
          logger.debug({ namespace }, "Vector namespace already gone");
          return;
        }
        throw error;
      }
    },
  };
};

let vectorIndex: VectorIndex | null = null;

/** The configured index, or null when the feature is not set up. */
export const getVectorIndex = (): VectorIndex | null => {
  if (!isVectorConfigured()) return null;
  vectorIndex ??= createUpstashVectorIndex();
  return vectorIndex;
};
