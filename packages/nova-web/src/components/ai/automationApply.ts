/* SPDX-License-Identifier: AGPL-3.0-only */
import type { AiPendingAction } from '../../api/types';

export function validAutomationConfigFromAction(action: AiPendingAction): Record<string, unknown> | null {
  if (action.action_type !== 'propose_automation_config') return null;
  if (Array.isArray(action.validation_errors) && action.validation_errors.length > 0) return null;
  const config = action.payload.automation_config;
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  return config as Record<string, unknown>;
}

export function lastValidAutomationConfig(actions: AiPendingAction[]): Record<string, unknown> | null {
  for (let i = actions.length - 1; i >= 0; i -= 1) {
    const config = validAutomationConfigFromAction(actions[i]!);
    if (config) return config;
  }
  return null;
}
