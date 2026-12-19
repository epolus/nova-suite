/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import { checklists as checklistsApi, incidents as incidentsApi, knowledge as knowledgeApi } from '../../api/client';
import type { Incident, JournalEntry } from '../../api/client';
import { buildIncidentUpdates, type EMPTY_FIELDS } from './incidentDetailFields';

type ActionParams = {
  id: string | undefined;
  inc: Incident | null;
  fields: typeof EMPTY_FIELDS;
  customFields: Record<string, unknown>;
  readonly: boolean;
  linkedProblemIds: string[];
  journalContent: string;
  journalType: string;
  journalVisible: boolean;
  setFormError: Dispatch<SetStateAction<string | null>>;
  setJournal: Dispatch<SetStateAction<JournalEntry[]>>;
  setJournalContent: Dispatch<SetStateAction<string>>;
  setKbResolveOpen: Dispatch<SetStateAction<boolean>>;
  refresh: () => Promise<void>;
  withSave: (fn: () => Promise<void>) => Promise<void>;
};

async function assertIncidentChecklistsComplete(incidentId: string): Promise<void> {
  const { checklist_instances } = await checklistsApi.listInstances('incident', incidentId);
  const openRequired = checklist_instances.reduce(
    (sum, instance) => sum + instance.open_required_count,
    0,
  );
  if (openRequired > 0) {
    throw new Error(
      `Complete ${openRequired} required checklist item${openRequired === 1 ? '' : 's'} before resolving`,
    );
  }
}

export function useIncidentDetailActions({
  id,
  inc,
  fields,
  customFields,
  readonly,
  linkedProblemIds,
  journalContent,
  journalType,
  journalVisible,
  setFormError,
  setJournal,
  setJournalContent,
  setKbResolveOpen,
  refresh,
  withSave,
}: ActionParams) {
  const tToast = useTranslations('common.toast');
  const handleUpdate = useCallback(async (): Promise<boolean> => {
    if (!id || !inc) return false;
    setFormError(null);
    if (!readonly) {
      const missing: string[] = [];
      if (!fields.assignmentGroupId) missing.push('Assignment Group');
      if (!fields.impact) missing.push('Impact');
      if (!fields.urgency) missing.push('Urgency');
      if (!fields.callerId) missing.push('Caller');
      if (!fields.serviceId && !fields.configurationItemId) missing.push('Service or Configuration Item');
      if (fields.status === 'pending' && !fields.pendingReason) missing.push('Pending Reason');
      if (fields.status === 'pending' && fields.pendingReason === 'waiting_for_problem' && !fields.relatedProblemId) {
        missing.push('Related Problem');
      }
      if (fields.status === 'resolved' && !fields.resolutionNotes.trim()) missing.push('Resolution Notes');
      if (missing.length > 0) {
        setFormError(`Please fill required fields: ${missing.join(', ')}`);
        return false;
      }
    }
    try {
      if (fields.status === 'resolved' || fields.status === 'closed') {
        await assertIncidentChecklistsComplete(id);
      }

      const pendingUpdates = buildIncidentUpdates(fields, inc);
      let priorityNote: string | undefined;
      if (pendingUpdates.impact || pendingUpdates.urgency) {
        const note = window.prompt('Work note required for priority change');
        if (!note || !note.trim()) {
          setFormError('A work note is required when changing priority');
          return false;
        }
        priorityNote = note.trim();
      }
      await withSave(async () => {
        const updates = { ...pendingUpdates };
        if (priorityNote) updates.priority_change_note = priorityNote;
        const prevCustom = inc.custom_fields || {};
        const customChanged = JSON.stringify(prevCustom) !== JSON.stringify(customFields);
        if (customChanged) {
          updates.custom_fields = customFields;
        }

        if (Object.keys(updates).length > 0) {
          await incidentsApi.update(id, updates);
        }

        const currentPrimaryProblemId = linkedProblemIds[0] || '';
        const nextPrimaryProblemId = fields.relatedProblemId || '';
        if (currentPrimaryProblemId && currentPrimaryProblemId !== nextPrimaryProblemId) {
          await incidentsApi.unrelateProblem(id, currentPrimaryProblemId);
        }
        if (nextPrimaryProblemId && nextPrimaryProblemId !== currentPrimaryProblemId) {
          await incidentsApi.relateProblem(id, nextPrimaryProblemId, 'related_to');
        }

        if (Object.keys(updates).length > 0 || currentPrimaryProblemId !== nextPrimaryProblemId) {
          await refresh();
          toast.success(tToast('saved'));
        }
      });
      return true;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save incident');
      return false;
    }
  }, [customFields, fields, id, inc, linkedProblemIds, readonly, refresh, setFormError, tToast, withSave]);

  const handleReopen = useCallback(
    () =>
      withSave(async () => {
        await incidentsApi.update(id!, { status: 'in_progress' });
        await refresh();
      }),
    [id, refresh, withSave],
  );

  const handleCancel = useCallback(
    () =>
      withSave(async () => {
        await incidentsApi.update(id!, { status: 'cancelled' });
        await refresh();
      }),
    [id, refresh, withSave],
  );

  const handleCallerClose = useCallback(
    () =>
      withSave(async () => {
        await incidentsApi.update(id!, { status: 'closed' });
        await refresh();
      }),
    [id, refresh, withSave],
  );

  const handleResolveWithKb = useCallback(
    async (kbId: string, resolutionNotes: string) => {
      if (!id || !inc) return;
      setFormError(null);
      try {
        await assertIncidentChecklistsComplete(id);
        await withSave(async () => {
          await knowledgeApi.linkIncidentResolution(id, kbId);
          await incidentsApi.update(id, {
            status: 'resolved',
            resolution_notes: resolutionNotes || null,
          });
          await refresh();
        });
        setKbResolveOpen(false);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Failed to resolve incident');
      }
    },
    [id, inc, refresh, setFormError, setKbResolveOpen, withSave],
  );

  const handleAddJournal = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!id || !journalContent.trim()) return;
      const entry = await incidentsApi.addJournal(id, {
        entry_type: journalType as 'comment' | 'work_note' | 'state_change' | 'assignment',
        content: journalContent,
        is_customer_visible: journalVisible,
      });
      setJournal((prev) => [entry, ...prev]);
      setJournalContent('');
    },
    [id, journalContent, journalType, journalVisible, setJournal, setJournalContent],
  );

  return {
    handleUpdate,
    handleReopen,
    handleCancel,
    handleCallerClose,
    handleResolveWithKb,
    handleAddJournal,
  };
}
