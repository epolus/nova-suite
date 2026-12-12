/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { config } from '../config';
import { redisIncrWindow, redisDecr, redisDel } from '../cache/redis';

/** Redis-backed counters keyed by tenant. Falls back to process memory when Redis is unavailable. */
export class TenantRateLimitStore implements Store {
  readonly prefix: string;
  private windowMs = 60_000;
  private readonly memory = new Map<string, { hits: number; resetAt: number }>();

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private memoryKey(key: string): string {
    return `${this.prefix}:${key}`;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const redisHits = config.redis.enabled
      ? await redisIncrWindow(`rl:${this.prefix}:${key}`, Math.ceil(this.windowMs / 1000))
      : null;
    if (redisHits != null) {
      return { totalHits: redisHits, resetTime: new Date(Date.now() + this.windowMs) };
    }
    const now = Date.now();
    const slot = this.memory.get(this.memoryKey(key));
    if (!slot || slot.resetAt <= now) {
      const next = { hits: 1, resetAt: now + this.windowMs };
      this.memory.set(this.memoryKey(key), next);
      return { totalHits: 1, resetTime: new Date(next.resetAt) };
    }
    slot.hits += 1;
    return { totalHits: slot.hits, resetTime: new Date(slot.resetAt) };
  }

  async decrement(key: string): Promise<void> {
    if (config.redis.enabled) await redisDecr(`rl:${this.prefix}:${key}`);
    const slot = this.memory.get(this.memoryKey(key));
    if (slot && slot.hits > 0) slot.hits -= 1;
  }

  async resetKey(key: string): Promise<void> {
    if (config.redis.enabled) await redisDel(`rl:${this.prefix}:${key}`);
    this.memory.delete(this.memoryKey(key));
  }
}
