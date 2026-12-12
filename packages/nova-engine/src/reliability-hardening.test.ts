/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { resolveMetricRoute } from './observability/metrics';
import { redactRedisUrl } from './cache/redis';
import { isNotificationDispatchPayload } from './temporal/workflow-start-queue';

describe('Phase 2 reliability hardening', () => {
  describe('resolveMetricRoute', () => {
    it('uses matched Express route templates', () => {
      expect(resolveMetricRoute({ baseUrl: '/api/incidents', route: { path: '/:id' } })).toBe('/api/incidents/:id');
    });

    it('normalizes unmatched paths to prevent Prometheus label cardinality DoS', () => {
      expect(resolveMetricRoute({ baseUrl: '', route: undefined })).toBe('unmatched');
    });
  });

  describe('redactRedisUrl', () => {
    it('redacts password and username from Redis URLs', () => {
      expect(redactRedisUrl('redis://default:s3cr3t@redis.internal:6379/0')).toBe('redis://***:***@redis.internal:6379/0');
      expect(redactRedisUrl('redis://:onlypass@redis.internal:6379')).toBe('redis://:***@redis.internal:6379');
      expect(redactRedisUrl('redis://redis.internal:6379')).toBe('redis://redis.internal:6379');
    });
  });

  describe('isNotificationDispatchPayload', () => {
    it('accepts alert entityType alongside other supported entities', () => {
      expect(isNotificationDispatchPayload({
        triggerKey: 'alert.fired',
        entityType: 'alert',
        entityId: 'a1',
      })).toBe(true);
    });

    it('rejects unsupported entityType values', () => {
      expect(isNotificationDispatchPayload({
        triggerKey: 'x',
        entityType: 'unknown_entity',
        entityId: 'id1',
      })).toBe(false);
    });
  });
});
