/* SPDX-License-Identifier: AGPL-3.0-only */
import { createIntuneConnector } from './intune';
import { createJamfConnector } from './jamf';
import type { DiscoveryConnector, DiscoverySourceConfig } from './types';

export function isDiscoverySourceType(sourceType: string | undefined): boolean {
  return sourceType === 'intune' || sourceType === 'jamf';
}

export function discoveryConnectorFromConfig(
  sourceType: string,
  cfg: DiscoverySourceConfig,
): DiscoveryConnector {
  if (sourceType === 'jamf') {
    return createJamfConnector({
      url: cfg.jamf_url || cfg.url || '',
      username: cfg.username || cfg.basic_username || '',
      password: cfg.password || cfg.basic_password || cfg.client_secret || '',
      clientId: cfg.client_id || cfg.oauth2_client_id || '',
      clientSecret: cfg.client_secret || cfg.oauth2_client_secret || '',
    });
  }
  return createIntuneConnector({
    tenantId: cfg.azure_tenant_id || cfg.tenant_id || '',
    clientId: cfg.client_id || cfg.oauth2_client_id || '',
    clientSecret: cfg.client_secret || cfg.oauth2_client_secret || '',
  });
}
