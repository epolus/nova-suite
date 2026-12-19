/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { attachments as attachmentsApi, knowledge as knowledgeApi, problems as problemsApi } from '@/api/client';
import type { Attachment } from '@/api/client';
import { useProblemDetail } from './useProblemDetail';
import { useProblemDetailActions } from './useProblemDetailActions';
import Spinner from '../../components/Spinner';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import {
  type TaskFormState,
  type KnownErrorFormState,
  type KbArticleSearchResult,
} from './ProblemDetailTabs';
import { ProblemDetailBody } from './ProblemDetailBody';
import { ProblemDetailHeader } from './ProblemDetailHeader';

export default function ProblemDetail() {
  const navigate = useNavigate();
  const {
    id,
    isNew,
    loading,
    saving,
    error,
    setError,
    problem,
    form,
    setForm,
    groups,
    ciItems,
    linkedIncidents,
    tasks,
    setTasks,
    knownErrors,
    setKnownErrors,
    relatedChanges,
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
  } = useProblemDetail();

  const [incidentSearch, setIncidentSearch] = useState('');
  const [incidentResults, setIncidentResults] = useState<Array<{ id: string; number: string; title: string; status: string }>>([]);
  const [activeTab, setActiveTab] = useState<'incidents' | 'tasks' | 'known_errors' | 'changes'>('incidents');

  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState('');
  const previewUrlRef = useRef<string | null>(null);
  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const emptyTaskForm = (): TaskFormState => ({
    title: '',
    description: '',
    task_type: 'rca',
    status: 'pending',
    assigned_to: '',
    assignment_group_id: form.assignment_group_id,
    due_date: '',
    cause_notes: '',
    workaround: '',
    proposed_fix: '',
  });
  const [taskForm, setTaskForm] = useState<TaskFormState>(emptyTaskForm);
  const [keForm, setKeForm] = useState<KnownErrorFormState>({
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
  const [kbSearch, setKbSearch] = useState('');
  const [kbResults, setKbResults] = useState<KbArticleSearchResult[]>([]);
  const [linkingKeId, setLinkingKeId] = useState<string | null>(null);
  const [linkKbSearch, setLinkKbSearch] = useState('');
  const [linkKbResults, setLinkKbResults] = useState<KbArticleSearchResult[]>([]);

  const canSearchIncidents = !!incidentSearch.trim() && !!id && !isNew;
  const canSearchKb = !!kbSearch.trim();
  const canSearchLinkKb = !!linkKbSearch.trim() && !!linkingKeId;

  const [prevCanSearch, setPrevCanSearch] = useState(canSearchIncidents);
  if (canSearchIncidents !== prevCanSearch) {
    setPrevCanSearch(canSearchIncidents);
    if (!canSearchIncidents) setIncidentResults([]);
  }

  const [prevCanSearchKb, setPrevCanSearchKb] = useState(canSearchKb);
  if (canSearchKb !== prevCanSearchKb) {
    setPrevCanSearchKb(canSearchKb);
    if (!canSearchKb) setKbResults([]);
  }

  const [prevCanSearchLinkKb, setPrevCanSearchLinkKb] = useState(canSearchLinkKb);
  if (canSearchLinkKb !== prevCanSearchLinkKb) {
    setPrevCanSearchLinkKb(canSearchLinkKb);
    if (!canSearchLinkKb) setLinkKbResults([]);
  }

  useEffect(() => {
    if (!canSearchIncidents) return;
    const t = setTimeout(() => {
      problemsApi.searchIncidents(incidentSearch).then((r) => setIncidentResults(r.incidents));
    }, 200);
    return () => clearTimeout(t);
  }, [canSearchIncidents, incidentSearch]);

  useEffect(() => {
    if (!canSearchKb) return;
    const query = kbSearch.trim();
    const t = setTimeout(() => {
      knowledgeApi.articles({ search: query, status: 'published' }).then((r) => {
        setKbResults(r.articles.map((a) => ({ id: a.id, number: a.number, title: a.title })));
      }).catch(() => setKbResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [canSearchKb, kbSearch]);

  useEffect(() => {
    if (!canSearchLinkKb) return;
    const query = linkKbSearch.trim();
    const t = setTimeout(() => {
      knowledgeApi.articles({ search: query, status: 'published' }).then((r) => {
        setLinkKbResults(r.articles.map((a) => ({ id: a.id, number: a.number, title: a.title })));
      }).catch(() => setLinkKbResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [canSearchLinkKb, linkKbSearch]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft' && prevId) goTo(prevId);
      if (e.key === 'ArrowRight' && nextId) goTo(nextId);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [prevId, nextId, goTo]);

  const [prevProblemGroupId, setPrevProblemGroupId] = useState(form.assignment_group_id);
  if (form.assignment_group_id !== prevProblemGroupId) {
    setPrevProblemGroupId(form.assignment_group_id);
    if (form.assignment_group_id) {
      setTaskForm((prev) => (
        prev.assignment_group_id ? prev : { ...prev, assignment_group_id: form.assignment_group_id }
      ));
    }
  }

  const {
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
  } = useProblemDetailActions({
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
  });

  const handleFileUpload = async (files: File[]) => {
    if (!id || isNew) return;
    setUploading(true);
    try {
      for (const file of files) {
        await attachmentsApi.upload('problem', id, file);
      }
      const aRes = await attachmentsApi.list('problem', id);
      setFileAttachments(aRes.attachments);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteAttachment = async (attId: string) => {
    if (!id || isNew) return;
    await attachmentsApi.delete(attId);
    const aRes = await attachmentsApi.list('problem', id);
    setFileAttachments(aRes.attachments);
  };

  const handlePreview = async (att: Attachment) => {
    if (!att.mime_type.startsWith('image/')) {
      attachmentsApi.download(att.id, att.file_name);
      return;
    }
    const url = await attachmentsApi.previewUrl(att.id);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    setPreviewName(att.file_name);
  };

  const closePreview = () => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewName('');
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) handleFileUpload(files);
  };

  if (loading) return <Spinner />;

  const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden';
  const selectCls = `${inputCls} bg-white`;
  const textareaCls = `${inputCls} resize-none`;

  return (
    <>
      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        saving={unsavedDialogSaving}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
        onSaveAndLeave={saveAndLeave}
      />
      <ProblemDetailHeader
        isNew={isNew}
        problem={problem}
        form={form}
        setForm={setForm}
        groups={groups}
        ciItems={ciItems}
        inputCls={inputCls}
        selectCls={selectCls}
        saving={saving}
        onSave={save}
        onBack={() => guardNavigate('/problems')}
        prevId={prevId}
        nextId={nextId}
        onGoTo={goTo}
      />

      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 font-medium">{error}</div>
      )}

      <ProblemDetailBody
        problem={problem}
        form={form}
        setForm={setForm}
        inputCls={inputCls}
        selectCls={selectCls}
        textareaCls={textareaCls}
        isNew={isNew}
        id={id}
        fileAttachments={fileAttachments}
        uploading={uploading}
        dragOver={dragOver}
        fileInputRef={fileInputRef}
        previewUrl={previewUrl}
        previewName={previewName}
        onDragOver={() => setDragOver(true)}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onFileChange={handleFileUpload}
        onPreview={handlePreview}
        onDeleteAttachment={handleDeleteAttachment}
        onClosePreview={closePreview}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        linkedIncidents={linkedIncidents}
        incidentSearch={incidentSearch}
        setIncidentSearch={setIncidentSearch}
        incidentResults={incidentResults}
        linkIncident={linkIncident}
        unlinkIncident={unlinkIncident}
        taskForm={taskForm}
        setTaskForm={setTaskForm}
        createTask={createTask}
        tasks={tasks}
        groups={groups}
        updateTask={updateTask}
        updateTaskStatus={updateTaskStatus}
        copyTaskAnalysis={copyTaskAnalysis}
        removeTask={removeTask}
        relatedChanges={relatedChanges}
        createChange={createChange}
        communicateWorkaround={communicateWorkaround}
        communicateFix={communicateFix}
        journalRevision={journalRevision}
        onLifecycleDone={reload}
        setError={setError}
        keForm={keForm}
        setKeForm={setKeForm}
        createKnownError={createKnownError}
        knownErrors={knownErrors}
        toggleKnownError={toggleKnownError}
        kbSearch={kbSearch}
        setKbSearch={setKbSearch}
        kbResults={kbResults}
        selectKbArticle={selectKbArticle}
        clearKbArticle={clearKbArticle}
        linkKbArticle={linkKbArticle}
        unlinkKbArticle={unlinkKbArticle}
        createKbFromKnownError={createKbFromKnownError}
        linkingKeId={linkingKeId}
        setLinkingKeId={setLinkingKeId}
        linkKbSearch={linkKbSearch}
        setLinkKbSearch={setLinkKbSearch}
        linkKbResults={linkKbResults}
      />
    </>
  );
}
