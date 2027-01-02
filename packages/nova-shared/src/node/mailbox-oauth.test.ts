/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  looksLikeOauthMailboxSecret,
  parseMailboxOAuthCredential,
} from './mailbox-oauth';

describe('mailbox oauth credentials', () => {
  it('detects oauth JSON secrets', () => {
    expect(looksLikeOauthMailboxSecret('user:pass')).toBe(false);
    expect(looksLikeOauthMailboxSecret(JSON.stringify({
      auth_type: 'oauth2',
      client_id: 'app',
      client_secret: 'secret',
      tenant_id: 'contoso',
    }))).toBe(true);
  });

  it('builds a Microsoft token URL from tenant_id', () => {
    const parsed = parseMailboxOAuthCredential(
      JSON.stringify({
        client_id: 'app',
        client_secret: 'secret',
        tenant_id: 'contoso',
      }),
      {},
      'support@contoso.com',
      'graph',
    );
    expect(parsed.username).toBe('support@contoso.com');
    expect(parsed.grantType).toBe('client_credentials');
    expect(parsed.tokenUrl).toContain('login.microsoftonline.com/contoso/');
    expect(parsed.scope).toBe('https://graph.microsoft.com/.default');
  });

  it('uses refresh_token grant when a refresh token is present', () => {
    const parsed = parseMailboxOAuthCredential(
      JSON.stringify({
        username: 'support@contoso.com',
        client_id: 'app',
        refresh_token: 'refresh',
        token_url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      }),
      {},
      'support@contoso.com',
      'imap',
    );
    expect(parsed.grantType).toBe('refresh_token');
    expect(parsed.scope).toBe('https://outlook.office365.com/.default');
  });
});
