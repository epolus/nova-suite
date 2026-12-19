/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Dispatch, SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router';
import { problems as problemsApi } from '@/api/client';
import type { KnownError, ProblemTask } from '@/api/client';
import type { KbArticleSearchResult, KnownErrorFormState, TaskFormState } from './ProblemDetailTabs';

const emptyKeForm = (): KnownErrorFormState => ({
  title: '',
  symptoms: '',
  workaround: '',
  root_cause: '',
  permanent_fix_eta: '',
  tags: '',
  severity: 'medium',
  is_active: true,
  kb_article_id: '',
  kb_article_label: '',
});

export function useProblemDetailActions({
  id,
  isNew,
  taskForm,
  setTaskForm,
  emptyTaskForm,
  keForm,
  setKeForm,
  setTasks,
  setKnownErrors,
  setKbSearch,
  setKbResults,
  setLinkingKeId,
  setLinkKbSearch,
  setLinkKbResults,
  setError,
  reload,
  navigate,
}: {
  id: string | undefined;
  isNew: boolean;
  taskForm: TaskFormState;
  setTaskForm: Dispatch<SetStateAction<TaskFormState>>;
  emptyTaskForm: () => TaskFormState;
  keForm: KnownErrorFormState;
  setKeForm: Dispatch<SetStateAction<KnownErrorFormState>>;
  setTasks: Dispatch<SetStateAction<ProblemTask[]>>;
  setKnownErrors: Dispatch<SetStateAction<KnownError[]>>;
  setKbSearch: Dispatch<SetStateAction<string>>;
  setKbResults: Dispatch<SetStateAction<KbArticleSearchResult[]>>;
  setLinkingKeId: Dispatch<SetStateAction<string | null>>;
  setLinkKbSearch: Dispatch<SetStateAction<string>>;
  setLinkKbResults: Dispatch<SetStateAction<KbArticleSearchResult[]>>;
  setError: (message: string) => void;
  reload: () => Promise<void>;
  navigate: NavigateFunction;
}) {
  const linkIncident = async (incidentId: string) => {
    if (!id || isNew) return;
    await problemsApi.linkIncident(id, incidentId);
    await reload();
  };

  const unlinkIncident = async (incidentId: string) => {
    if (!id || isNew) return;
    await problemsApi.unlinkIncident(id, incidentId);
    await reload();
  };

  const createTask = async () => {
    if (!id || isNew || !taskForm.title.trim()) return;
    await problemsApi.createTask(id, {
      title: taskForm.title.trim(),
      description: taskForm.description || null,
      task_type: taskForm.task_type as ProblemTask['task_type'],
      status: taskForm.status as ProblemTask['status'],
      assigned_to: taskForm.assigned_to || null,
      assignment_group_id: taskForm.assignment_group_id || null,
      due_date: taskForm.due_date || null,
      cause_notes: taskForm.cause_notes || null,
      workaround: taskForm.workaround || null,
      proposed_fix: taskForm.proposed_fix || null,
    });
    const tRes = await problemsApi.tasks(id);
    setTasks(tRes.tasks);
    setTaskForm(emptyTaskForm());
  };

  const updateTask = async (task: ProblemTask, data: Partial<ProblemTask>) => {
    if (!id || isNew) return;
    await problemsApi.updateTask(id, task.id, data);
    const tRes = await problemsApi.tasks(id);
    setTasks(tRes.tasks);
  };

  const copyTaskAnalysis = async (taskId: string) => {
    if (!id || isNew) return;
    setError('');
    try {
      await problemsApi.copyTaskAnalysis(id, taskId);
      await reload();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to copy analysis');
    }
  };

  const updateTaskStatus = async (task: ProblemTask, status: ProblemTask['status']) => {
    if (!id || isNew) return;
    await problemsApi.updateTask(id, task.id, { status });
    const tRes = await problemsApi.tasks(id);
    setTasks(tRes.tasks);
  };

  const removeTask = async (taskId: string) => {
    if (!id || isNew) return;
    await problemsApi.deleteTask(id, taskId);
    const tRes = await problemsApi.tasks(id);
    setTasks(tRes.tasks);
  };

  const createKnownError = async () => {
    if (!id || isNew || !keForm.title.trim() || !keForm.symptoms.trim() || !keForm.workaround.trim()) return;
    await problemsApi.createKnownError(id, {
      title: keForm.title.trim(),
      symptoms: keForm.symptoms.trim(),
      workaround: keForm.workaround.trim(),
      root_cause: keForm.root_cause.trim() || null,
      permanent_fix_eta: keForm.permanent_fix_eta || null,
      tags: keForm.tags.split(',').map((x) => x.trim()).filter(Boolean),
      severity: keForm.severity as KnownError['severity'],
      is_active: keForm.is_active,
      kb_article_id: keForm.kb_article_id || null,
    });
    const keRes = await problemsApi.knownErrors(id);
    setKnownErrors(keRes.known_errors);
    setKeForm(emptyKeForm());
    setKbSearch('');
    setKbResults([]);
  };

  const toggleKnownError = async (ke: KnownError) => {
    if (!id || isNew) return;
    setError('');
    try {
      await problemsApi.updateKnownError(id, ke.id, { is_active: !ke.is_active });
      const keRes = await problemsApi.knownErrors(id);
      setKnownErrors(keRes.known_errors);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update known error');
    }
  };

  const selectKbArticle = (article: KbArticleSearchResult) => {
    setKeForm((p) => ({
      ...p,
      kb_article_id: article.id,
      kb_article_label: `${article.number} — ${article.title}`,
    }));
    setKbSearch('');
    setKbResults([]);
  };

  const clearKbArticle = () => {
    setKeForm((p) => ({ ...p, kb_article_id: '', kb_article_label: '' }));
  };

  const linkKbArticle = async (ke: KnownError, articleId: string) => {
    if (!id || isNew) return;
    await problemsApi.linkKnownErrorKbArticle(id, ke.id, articleId);
    const keRes = await problemsApi.knownErrors(id);
    setKnownErrors(keRes.known_errors);
    setLinkingKeId(null);
    setLinkKbSearch('');
    setLinkKbResults([]);
  };

  const createKbFromKnownError = async (ke: KnownError) => {
    if (!id || isNew) return;
    const created = await problemsApi.createKnownErrorKnowledge(id, ke.id);
    navigate(`/knowledge?articleId=${created.id}`);
  };

  const unlinkKbArticle = async (ke: KnownError) => {
    if (!id || isNew) return;
    await problemsApi.unlinkKnownErrorKbArticle(id, ke.id);
    const keRes = await problemsApi.knownErrors(id);
    setKnownErrors(keRes.known_errors);
  };

  const communicateWorkaround = async () => {
    if (!id || isNew) return;
    setError('');
    try {
      await problemsApi.communicateWorkaround(id);
      await reload();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to communicate workaround');
    }
  };

  const communicateFix = async () => {
    if (!id || isNew) return;
    setError('');
    try {
      await problemsApi.communicateFix(id);
      await reload();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to communicate fix');
    }
  };

  const createChange = async (kind: 'normal' | 'emergency') => {
    if (!id || isNew) return;
    setError('');
    try {
      const created = await problemsApi.createChange(id, kind);
      navigate(`/changes/${created.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create change');
    }
  };

  return {
    linkIncident,
    unlinkIncident,
    createTask,
    updateTask,
    copyTaskAnalysis,
    updateTaskStatus,
    removeTask,
    createKnownError,
    toggleKnownError,
    selectKbArticle,
    clearKbArticle,
    linkKbArticle,
    createKbFromKnownError,
    unlinkKbArticle,
    communicateWorkaround,
    communicateFix,
    createChange,
  };
}
