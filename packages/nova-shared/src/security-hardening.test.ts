/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it, vi } from 'vitest';
import { assertPublicHost } from './node/public-http-url';
import { parseInboundAlerts } from './alert-inbound';
import { resolveCredentialTemplateValues } from './automation-runtime';

describe('Phase 1 security hardening', () => {
  describe('assertPublicHost (SFTP/IMAP/HTTP SSRF protection)', () => {
    it('blocks localhost, metadata IP, RFC1918, and IPv6 loopback/ULA', async () => {
      for (const host of [
        'localhost',
        '127.0.0.1',
        '169.254.169.254',
        '10.0.0.5',
        '172.16.0.1',
        '192.168.1.10',
        '::1',
        'fc00::1',
      ]) {
        await expect(assertPublicHost(host)).rejects.toThrow();
      }
    });

    it('blocks public hostnames that resolve to private/metadata IPs via DNS', async () => {
      const fakeLookup = vi.fn(async () => [{ address: '169.254.169.254', family: 4 }]);
      await expect(assertPublicHost('rebind.example.com', fakeLookup)).rejects.toThrow(/not allowed/i);
    });

    it('allows public hostnames resolving to public IPs and returns pinned address', async () => {
      const fakeLookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
      const pinned = await assertPublicHost('example.com', fakeLookup);
      expect(pinned).toEqual({ address: '93.184.216.34', family: 4 });
    });

    it('allows a private host when it is listed in NOVA_PRIVATE_HOST_ALLOWLIST', async () => {
      const previous = process.env.NOVA_PRIVATE_HOST_ALLOWLIST;
      process.env.NOVA_PRIVATE_HOST_ALLOWLIST = 'imap.internal,10.0.0.5';
      try {
        await expect(assertPublicHost('10.0.0.5')).resolves.toEqual({ address: '10.0.0.5', family: 4 });
      } finally {
        if (previous === undefined) delete process.env.NOVA_PRIVATE_HOST_ALLOWLIST;
        else process.env.NOVA_PRIVATE_HOST_ALLOWLIST = previous;
      }
    });
  });

  describe('parseInboundAlerts source_url validation', () => {
    it('drops javascript: and data: source_url payloads', () => {
      const jsAlerts = parseInboundAlerts({
        title: 'Test',
        source_url: 'javascript:alert(document.cookie)',
      });
      expect(jsAlerts?.[0]?.sourceUrl).toBeNull();

      const dataAlerts = parseInboundAlerts({
        title: 'Test',
        source_url: 'data:text/html,<script>alert(1)</script>',
      });
      expect(dataAlerts?.[0]?.sourceUrl).toBeNull();
    });

    it('preserves valid https source_url values', () => {
      const ok = parseInboundAlerts({
        title: 'Test',
        source_url: 'https://monitoring.example.com/alerts/123',
      });
      expect(ok?.[0]?.sourceUrl).toBe('https://monitoring.example.com/alerts/123');
    });
  });

  describe('resolveCredentialTemplateValues OAuth2 secret isolation', () => {
    it('exposes only access_token/token_type and never leaks client_secret', async () => {
      const fakeFetch = vi.fn(async () => new Response(
        JSON.stringify({ access_token: 'tok-123', token_type: 'Bearer', expires_in: 300 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ));
      const resolved = await resolveCredentialTemplateValues(
        'tenant-oauth-test',
        {
          my_oauth: JSON.stringify({
            type: 'oauth2_client_credentials',
            token_url: 'https://idp.example.com/oauth/token',
            client_id: 'cid',
            client_secret: 'SUPER_SECRET_NEVER_EXPOSE',
            scope: 'read',
          }),
        },
        undefined,
        fakeFetch,
      );
      const cred = resolved.my_oauth as Record<string, string>;
      expect(cred.access_token).toBe('tok-123');
      expect(cred.token_type).toBe('Bearer');
      expect('client_secret' in cred).toBe(false);
    });
  });
});
