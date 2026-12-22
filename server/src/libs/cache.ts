import type { Request } from "express";
import { Redis } from "@upstash/redis";
import { env } from "../config/keys.js";
import logger from "../config/logger.js";

const CACHE_PREFIX = "ownashop:v1";
const DEFAULT_TTL = 3600; // 1 hour

// Upstash Redis client. The REST client needs no persistent connection, so it
// survives serverless cold starts and is shared with the rate limiter.
let client: Redis | null = null;

export const isCacheConfigured = (): boolean =>
  Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);

const getClient = (): Redis | null => {
  if (!isCacheConfigured()) return null;
  if (!client) {
    client = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
      // The cache stores opaque JSON strings; the middleware parses them.
      automaticDeserialization: false,
    });
    logger.info("Redis cache client initialised");
  }
  return client;
};

/**
 * Build a consistent cache key from the request.
 * Uses baseUrl + path so keys are unambiguous across mounted routers
 * (req.path alone is stripped of the mount point inside a router).
 */
export const buildCacheKey = (path: string, queryString?: string): string =>
  queryString ? `${CACHE_PREFIX}:${path}:${queryString}` : `${CACHE_PREFIX}:${path}`;

const sortedQueryString = (query: Request["query"]): string => {
  if (Object.keys(query).length === 0) return "";
  return new URLSearchParams(
    Object.entries(query)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, String(v)]),
  ).toString();
};

/**
 * Responses are tenant-scoped, so the key must be too: two traders with the
 * same path and query must never share an entry. Role is included because some
 * endpoints vary by tenant role. Mount the middleware after `requireTenant`.
 */
const requestScope = (req: Request): string => {
  const tenantId = req.tenant?.id ?? req.session?.tenantId;
  if (!tenantId) return "public";
  // Location scope must be part of the key: two members with different
  // assigned stores can hit the same cached list URL and must not share it.
  const storeScope =
    req.tenant === undefined
      ? "legacy"
      : req.tenant.storeIds === null
        ? "all"
        : [...req.tenant.storeIds].sort().join(",");
  return `t:${tenantId}:${req.tenant?.role ?? "member"}:s:${storeScope}`;
};

export const generateCacheKey = (req: Request, suffix?: string): string => {
  // Include sorted query string so ordering doesn't matter
  const key = buildCacheKey(
    `${req.baseUrl}${req.path}`,
    sortedQueryString(req.query) || undefined,
  );
  const scoped = `${key}:${requestScope(req)}`;
  return suffix ? `${scoped}:${suffix}` : scoped;
};

/**
 * List-namespace generations - targeted invalidation for parameterized lists.
 * List keys embed the current generation; a write bumps it instead of scanning
 * and deleting every key. Generations are cached in-process (10s) so reads
 * rarely pay an extra round-trip, and stored with a long TTL so they always
 * outlive the data keys they version.
 */
const GEN_TTL_SECONDS = 30 * 24 * 3600;
const GEN_CACHE_MS = 10_000;
const generationCache = new Map<string, { gen: number; at: number }>();

const generationKey = (namespace: string): string =>
  `${CACHE_PREFIX}:gen:${namespace}`;

export const getListGeneration = async (namespace: string): Promise<number> => {
  const cached = generationCache.get(namespace);
  if (cached && Date.now() - cached.at < GEN_CACHE_MS) return cached.gen;
  const raw = await getCache(generationKey(namespace));
  const gen = raw ? Number.parseInt(raw, 10) || 0 : 0;
  generationCache.set(namespace, { gen, at: Date.now() });
  return gen;
};

export const bumpListGeneration = async (namespace: string): Promise<void> => {
  const gen = (await getListGeneration(namespace)) + 1;
  generationCache.set(namespace, { gen, at: Date.now() });
  await setCache(generationKey(namespace), String(gen), GEN_TTL_SECONDS);
};

/** Versioned key for cacheable list endpoints. */
export const generateVersionedKey = async (
  req: Request,
  namespace: string,
): Promise<string> => {
  const gen = await getListGeneration(namespace);
  return generateCacheKey(req, `v${gen}`);
};

/**
 * Get a value from cache.
 * Returns `null` on miss, when caching is not configured, or on error.
 */
export const getCache = async (key: string): Promise<string | null> => {
  const redis = getClient();
  if (!redis) return null;

  try {
    const result = await redis.get<string>(key);
    if (result !== null && result !== undefined) {
      logger.debug({ cacheKey: key }, "Cache HIT");
      return String(result);
    }
    logger.debug({ cacheKey: key }, "Cache MISS");
    return null;
  } catch (error) {
    logger.warn(
      { err: error, cacheKey: key },
      "Cache GET error - proceeding without cache",
    );
    return null;
  }
};

/** Set a value in cache with a TTL in seconds. */
export const setCache = async (
  key: string,
  value: string,
  ttl: number = DEFAULT_TTL,
): Promise<boolean> => {
  const redis = getClient();
  if (!redis) return false;

  try {
    await redis.set(key, value, { ex: ttl });
    logger.debug({ cacheKey: key, ttl }, "Cache SET");
    return true;
  } catch (error) {
    logger.warn({ err: error, cacheKey: key }, "Cache SET error");
    return false;
  }
};

/** Delete a single cache key. */
export const deleteCache = async (key: string): Promise<boolean> => {
  const redis = getClient();
  if (!redis) return false;

  try {
    await redis.del(key);
    logger.debug({ cacheKey: key }, "Cache DELETED");
    return true;
  } catch (error) {
    logger.warn({ err: error, cacheKey: key }, "Cache DELETE error");
    return false;
  }
};

/**
 * Delete every Ownashop cache key (not the whole database - rate-limit counters
 * and any other Upstash data in this database are left alone). Use sparingly.
 */
export const flushCache = async (): Promise<boolean> => {
  const redis = getClient();
  if (!redis) return false;

  try {
    let cursor = "0";
    do {
      const [nextCursor, keys] = await redis.scan(cursor, {
        match: `${CACHE_PREFIX}:*`,
        count: 100,
      });
      cursor = String(nextCursor);
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");

    logger.info("Cache flushed");
    return true;
  } catch (error) {
    logger.warn({ err: error }, "Cache FLUSH error");
    return false;
  }
};
