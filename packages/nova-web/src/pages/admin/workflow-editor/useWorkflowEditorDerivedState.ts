/* SPDX-License-Identifier: AGPL-3.0-only */
import { useMemo } from 'react';
import { diffObjects } from './diff';
import {
  stableConfigJson,
  type EditorSnapshot,
  type PersistedUnifiedDefinition,
} from './definition';

export function parseAutomationConfigJson(automationConfigJson: string): {
  value: Record<string, unknown>;
  valid: boolean;
} {
  try {
    const raw = JSON.parse(automationConfigJson || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { value: {} as Record<string, unknown>, valid: false };
    }
    return { value: raw as Record<string, unknown>, valid: true };
  } catch {
    return { value: {} as Record<string, unknown>, valid: false };
  }
}

export function useWorkflowEditorDerivedState({
  automationConfigJson,
  workflowType,
  loadedPublishedDefinition,
  definitionId,
  definitionName,
  baseline,
}: {
  automationConfigJson: string;
  workflowType: string;
  loadedPublishedDefinition: Record<string, unknown> | null;
  definitionId: string | null;
  definitionName: string;
  baseline: EditorSnapshot | null;
}) {
  const parsedAutomationConfig = useMemo(
    () => parseAutomationConfigJson(automationConfigJson),
    [automationConfigJson],
  );

  const serializedDraft = useMemo<PersistedUnifiedDefinition>(() => ({
    kind: 'unified_automation_designer_v1',
    workflowType,
    automationConfig: parsedAutomationConfig.value,
  }), [workflowType, parsedAutomationConfig.value]);

  const diffChanges = useMemo(() => {
    if (!loadedPublishedDefinition) return [];
    return diffObjects(loadedPublishedDefinition, serializedDraft as unknown as Record<string, unknown>);
  }, [loadedPublishedDefinition, serializedDraft]);

  const currentSnapshot = useMemo<EditorSnapshot>(() => ({
    definitionId,
    definitionName,
    workflowType,
    config: stableConfigJson(automationConfigJson),
  }), [automationConfigJson, definitionId, definitionName, workflowType]);

  const isDirty = Boolean(
    baseline && (
      baseline.definitionId !== currentSnapshot.definitionId ||
      baseline.definitionName !== currentSnapshot.definitionName ||
      baseline.workflowType !== currentSnapshot.workflowType ||
      baseline.config !== currentSnapshot.config
    ),
  );

  return {
    parsedAutomationConfig,
    serializedDraft,
    diffChanges,
    hasPublished: loadedPublishedDefinition !== null,
    currentSnapshot,
    isDirty,
  };
}
