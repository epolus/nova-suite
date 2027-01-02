/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { attachments as attachmentsApi, cmdb, problems as problemsApi } from '@/api/client';
import type { AssignmentGroupItem, Attachment, CI, KnownError, Problem, ProblemChangeLink, ProblemIncidentLink, ProblemTask } from '@/api/client';
import { useProblem, useInvalidateProblems, useInvalidateReferenceData } from '@/hooks/queries';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { hasProblemFormChanges } from './problemDetailFields';

export const EMPTY_PROBLEM_FORM = {
  title: '',
  description: '',
  impact: 'medium' as Problem['impact'],
  urgency: 'medium' as Problem['urgency'],
  category: '',
  status: 'new' as Problem['status'],
  assignment_group_id: '',
  assigned_to: '',
  affected_ci: '',
  root_cause: '',
  symptoms: '',
  workaround: '',
  permanent_fix: '',
  resolution_notes: '',
  custom_fields: {} as Record<string, unknown>,
};

export type ProblemFormState = typeof EMPTY_PROBLEM_FORM;

export function formFromDetail(problem: Problem): ProblemFormState {
  return {
    title: problem.title,
    description: problem.description || '',
    impact: problem.impact,
    urgency: problem.urgency || 'medium',
    category: problem.category || '',
    status: problem.status,
    assignment_group_id: problem.assignment_group_id || '',
    assigned_to: problem.assigned_to || '',
    affected_ci: problem.affected_ci || '',
    root_cause: problem.root_cause || '',
    symptoms: problem.symptoms || '',
    workaround: problem.workaround || '',
    permanent_fix: problem.permanent_fix || '',
    resolution_notes: problem.resolution_notes || '',
    custom_fields: problem.custom_fields || {},
  };
}

async function fetchProblemReferenceData(
  id: string | undefined,
  isNew: boolean,
  listParams: Record<string, string>,
) {
  const [gRes, ciRes] = await Promise.all([
    problemsApi.assignmentGroups(),
    cmdb.items({ status: 'installed' }, 1, 100),
  ]);
  const base = {
    groups: gRes.assignment_groups,
    ciItems: ciRes.items,
    linkedIncidents: [] as ProblemIncidentLink[],
    tasks: [] as ProblemTask[],
    knownErrors: [] as KnownError[],
    relatedChanges: [] as ProblemChangeLink[],
    prevId: null as string | null,
    nextId: null as string | null,
    fileAttachments: [] as Attachment[],
  };
  if (isNew || !id) return base;

  const [lRes, tRes, keRes, chRes, navRes, aRes] = await Promise.all([
    problemsApi.linkedIncidents(id),
    problemsApi.tasks(id),
    problemsApi.knownErrors(id),
    problemsApi.changes(id),
    problemsApi.nav(id, listParams),
    attachmentsApi.list('problem', id),
  ]);
  return {
    ...base,
    linkedIncidents: lRes.incidents,
    tasks: tRes.tasks,
    knownErrors: keRes.known_errors,
    relatedChanges: chRes.changes,
    prevId: navRes.prev_id,
    nextId: navRes.next_id,
    fileAttachments: aRes.attachments,
  };
}

export function useProblemDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const listParams = useMemo<Record<string, string>>(
    () => (location.state as { listParams?: Record<string, string> })?.listParams || {},
    [location.state],
  );
  const isNew = !id || id === 'new';
  const invalidateProblems = useInvalidateProblems();
  const invalidateReference = useInvalidateReferenceData();

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_PROBLEM_FORM);
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [ciItems, setCiItems] = useState<CI[]>([]);
  const [linkedIncidents, setLinkedIncidents] = useState<ProblemIncidentLink[]>([]);
  const [tasks, setTasks] = useState<ProblemTask[]>([]);
  const [knownErrors, setKnownErrors] = useState<KnownError[]>([]);
  const [relatedChanges, setRelatedChanges] = useState<ProblemChangeLink[]>([]);
  const [prevId, setPrevId] = useState<string | null>(null);
  const [nextId, setNextId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [fileAttachments, setFileAttachments] = useState<Attachment[]>([]);
  const [refLoading, setRefLoading] = useState(true);
  const [journalRevision, setJournalRevision] = useState(0);

  const { data: problem, isLoading: problemLoading, refetch: refetchProblem } = useProblem(isNew ? undefined : id);

  const refKey = `${id}|${isNew}|${JSON.stringify(listParams)}`;
  const [prevRefKey, setPrevRefKey] = useState(refKey);
  if (refKey !== prevRefKey) {
    setPrevRefKey(refKey);
    setRefLoading(true);
  }

  // Leave this unset. A cached record is already defined on the first render.
  const [prevProblem, setPrevProblem] = useState<Problem | undefined>(undefined);
  if (problem !== prevProblem) {
    setPrevProblem(problem);
    if (problem) setForm(formFromDetail(problem));
  }

  const applyReferenceData = useCallback((data: Awaited<ReturnType<typeof fetchProblemReferenceData>>) => {
    setGroups(data.groups);
    setCiItems(data.ciItems);
    setLinkedIncidents(data.linkedIncidents);
    setTasks(data.tasks);
    setKnownErrors(data.knownErrors);
    setRelatedChanges(data.relatedChanges);
    setPrevId(data.prevId);
    setNextId(data.nextId);
    setFileAttachments(data.fileAttachments);
    if (isNew) setForm(EMPTY_PROBLEM_FORM);
  }, [isNew]);

  const loadReferenceData = useCallback(async () => {
    setRefLoading(true);
    try {
      applyReferenceData(await fetchProblemReferenceData(id, isNew, listParams));
    } finally {
      setRefLoading(false);
    }
  }, [applyReferenceData, id, isNew, listParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchProblemReferenceData(id, isNew, listParams);
        if (cancelled) return;
        applyReferenceData(data);
      } finally {
        if (!cancelled) setRefLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [applyReferenceData, id, isNew, listParams]);

  const loading = problemLoading || refLoading;

  const isFormDirty = useMemo(
    () => hasProblemFormChanges(form, problem ?? null, isNew),
    [form, problem, isNew],
  );

  const saveRef = useRef<() => Promise<boolean>>(async () => false);

  const {
    dialogOpen: unsavedDialogOpen,
    saving: unsavedDialogSaving,
    guardNavigate,
    allowNextNavigation,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    isDirty: isFormDirty,
    onSave: useCallback(() => saveRef.current(), []),
  });

  const save = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    setError('');
    try {
      if (!form.assignment_group_id) {
        setError('Assignment Group is required');
        return false;
      }
      const payload = {
        title: form.title,
        description: form.description,
        impact: form.impact,
        urgency: form.urgency,
        category: form.category,
        assignment_group_id: form.assignment_group_id,
        assigned_to: form.assigned_to || null,
        affected_ci: form.affected_ci || null,
        root_cause: form.root_cause,
        symptoms: form.symptoms,
        workaround: form.workaround,
        permanent_fix: form.permanent_fix,
        resolution_notes: form.resolution_notes,
        custom_fields: form.custom_fields,
      };

      if (isNew || !id) {
        const created = await problemsApi.create(payload);
        invalidateReference.problemPicker();
        allowNextNavigation();
        navigate(`/problems/${created.id}`, { replace: true, state: { listParams } });
      } else {
        await problemsApi.update(id, payload);
        await refetchProblem();
        await loadReferenceData();
        setJournalRevision((n) => n + 1);
        invalidateProblems();
        invalidateReference.problemPicker();
      }
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save problem');
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    allowNextNavigation,
    form,
    id,
    invalidateProblems,
    invalidateReference,
    isNew,
    listParams,
    loadReferenceData,
    navigate,
    refetchProblem,
  ]);

  useEffect(() => {
    saveRef.current = save;
  });

  const goTo = useCallback(
    (targetId: string) => {
      guardNavigate(`/problems/${targetId}`, { state: { listParams }, replace: true });
    },
    [guardNavigate, listParams],
  );

  const reload = async () => {
    await refetchProblem();
    await loadReferenceData();
    setJournalRevision((n) => n + 1);
  };

  return {
    id,
    isNew,
    listParams,
    loading,
    saving,
    error,
    setError,
    problem: problem ?? null,
    form,
    setForm,
    groups,
    ciItems,
    linkedIncidents,
    setLinkedIncidents,
    tasks,
    setTasks,
    knownErrors,
    setKnownErrors,
    relatedChanges,
    setRelatedChanges,
    prevId,
    nextId,
    fileAttachments,
    setFileAttachments,
    journalRevision,
    goTo,
    save,
    reload,
    guardNavigate,
    unsavedDialogOpen,
    unsavedDialogSaving,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  };
}
