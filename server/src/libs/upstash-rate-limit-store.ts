import { Redis } from "@upstash/redis";
import type {
  ClientRateLimitInfo,
  IncrementResponse,
  Options,
  Store,
} from "express-rate-limit";
import { env } from "../config/keys.js";

// Atomically increment and start the window on the first hit, then return the
// remaining TTL so resetTime is exact. One round trip per request.
const INCREMENT_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return {count, ttl}
`;

/**
 * Shared rate-limit store backed by Upstash Redis (REST).
 *
 * Used when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set;
 * otherwise the middleware falls back to the MongoDB store. The REST client
 * needs no persistent connection, so it also works on serverless deployments.
 */
export class UpstashRateLimitStore implements Store {
  windowMs = 60_000;
  prefix: string;
  localKeys = false;
  private readonly client: Redis;

  constructor(prefix: string) {
    this.prefix = prefix;
    this.client = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private key(key: string): string {
    return `${this.prefix}${key}`;
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const [totalHits, ttl] = await Promise.all([
      this.client.get<number>(this.key(key)),
      this.client.pttl(this.key(key)),
    ]);
    if (totalHits === null || ttl < 0) return undefined;
    return {
      totalHits: Number(totalHits),
      resetTime: new Date(Date.now() + ttl),
    };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const result = (await this.client.eval(
      INCREMENT_SCRIPT,
      [this.key(key)],
      [this.windowMs],
    )) as [number, number];
    const [totalHits, ttl] = result;

    return {
      totalHits: Number(totalHits),
      resetTime: new Date(Date.now() + (ttl > 0 ? ttl : this.windowMs)),
    };
  }

  async decrement(key: string): Promise<void> {
    await this.client.decr(this.key(key));
  }

  async resetKey(key: string): Promise<void> {
    await this.client.del(this.key(key));
  }
}
