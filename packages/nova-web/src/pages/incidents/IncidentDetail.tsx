/* SPDX-License-Identifier: AGPL-3.0-only */
import { useSearchParams } from 'react-router';
import { attachments as attachmentsApi } from '../../api/client';
import { AttachmentCard } from '../../components/AttachmentCard';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import RelatedRecordsCard from '../../components/RelatedRecordsCard';
import WorkLogsCard from '../../components/WorkLogsCard';
import SatisfactionCard from '../../components/SatisfactionCard';
import ChecklistsCard from '../../components/ChecklistsCard';
import Spinner from '../../components/Spinner';
import { Button } from '../../components/ui/button';
import { useIncidentDetail } from './useIncidentDetail';
import { useSetAiContext } from '../../components/ai/aiAssistantContext';
import { useTranslations } from 'use-intl';
import { IncidentDetailHeader } from './IncidentDetailHeader';
import { IncidentCallerCard, IncidentServiceContextCard } from './incidentFormCards';
import { IncidentDetailsCard, IncidentJournalCard } from './incidentActivity';
import { KbResolveModal } from './KbResolveModal';
import { IncidentIntelligenceSidebar } from './IncidentIntelligenceSidebar';
import { IncidentCollaborationCard } from './IncidentCollaborationCard';
import { AiTriageSuggestions } from './AiTriageSuggestions';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import { DetailShell } from '../../components/DetailShell';
import { EntityTabs } from '../../components/EntityTabs';

export default function IncidentDetail() {
  const d = useIncidentDetail();
  const {
    id, navigate, inc, loading, loadError, formError,
    intelligenceOpen, saving, isFulfiller, readonly, refresh,
    fileAttachments, attachmentsLoading, uploading, dragOver, setDragOver, fileInputRef,
    previewUrl, previewName, closePreview,
    kbSuggestions, kbResolveOpen, setKbResolveOpen, handleResolveWithKb,
    handleDrop, handleFileUpload, handleDeleteAttachment, handlePreview, formatSize,
    unsavedDialogOpen, unsavedDialogSaving, stayOnPage, leaveWithoutSaving, saveAndLeave,
  } = d;

  const tIncidents = useTranslations('pages.incidents');
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = requestedTab === 'work' || requestedTab === 'links' ? requestedTab : 'conversation';
  const setTab = (next: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'conversation') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  useSetAiContext(inc ? { incidentId: inc.id } : undefined);

  if (loading) return <Spinner />;
  if (!inc) {
    return (
      <>
        <PageHeader title={tIncidents('notFoundTitle')} description={tIncidents('notFoundDescription')} />
        <Card>
          <p className="text-sm text-gray-700 mb-4">
            {loadError || tIncidents('notFoundMessage')}
          </p>
          <Button type="button" variant="outline" onClick={() => navigate('/incidents')}>
            {tIncidents('backToIncidents')}
          </Button>
        </Card>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <IncidentDetailHeader d={d} />

      {formError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg border border-destructive/20 bg-destructive/10 text-sm font-medium text-destructive"
        >
          {formError}
        </div>
      )}

      {isFulfiller && id && (
        <AiTriageSuggestions
          incidentId={id}
          readonly={readonly}
          onApplied={refresh}
        />
      )}

      <DetailShell
        lead={
          <EntityTabs
            value={activeTab}
            onChange={setTab}
            tabs={[
              { id: 'conversation', label: tIncidents('tabs.conversation') },
              { id: 'work', label: tIncidents('tabs.work') },
              { id: 'links', label: tIncidents('tabs.links') },
            ]}
          />
        }
        aside={
          <Card className="divide-y divide-border">
            <div className="pb-6">
              <IncidentCallerCard d={d} />
            </div>
            <div className="pt-6">
              <IncidentServiceContextCard d={d} />
            </div>
          </Card>
        }
        insights={intelligenceOpen ? <IncidentIntelligenceSidebar d={d} /> : undefined}
      >
        {activeTab === 'conversation' && (
          <div className="space-y-6">
            <IncidentDetailsCard d={d} />
            <IncidentJournalCard d={d} />
          </div>
        )}

        {activeTab === 'work' && (
          <div className="space-y-6">
            <AttachmentCard
              attachments={fileAttachments}
              loading={attachmentsLoading}
              uploading={uploading}
              dragOver={dragOver}
              fileInputRef={fileInputRef}
              previewUrl={previewUrl}
              previewName={previewName}
              onDragOver={() => setDragOver(true)}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClickZone={() => fileInputRef.current?.click()}
              onFileChange={(files) => handleFileUpload(files)}
              onPreview={handlePreview}
              onDownload={(a) => attachmentsApi.download(a.id, a.file_name)}
              onDelete={handleDeleteAttachment}
              onClosePreview={closePreview}
              formatSize={formatSize}
            />
            {id && <WorkLogsCard entityType="incident" entityId={id} readonly={readonly} />}
            {id && (
              <ChecklistsCard
                entityType="incident"
                entityId={id}
                readonly={readonly || inc.status === 'resolved' || inc.status === 'closed'}
              />
            )}
            {id && (inc.status === 'resolved' || inc.status === 'closed') && (
              <SatisfactionCard incidentId={id} />
            )}
          </div>
        )}

        {activeTab === 'links' && id && (
          <div className="space-y-6">
            <IncidentCollaborationCard key={inc.id} incident={inc} readonly={readonly} linkedProblemIds={d.linkedProblemIds} />
            <RelatedRecordsCard
              entityType="incident"
              entityId={id}
              readonly={readonly}
            />
          </div>
        )}
      </DetailShell>

      {kbResolveOpen && (
        <KbResolveModal
          kbSuggestions={kbSuggestions}
          saving={saving}
          onResolve={handleResolveWithKb}
          onClose={() => setKbResolveOpen(false)}
        />
      )}

      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        saving={unsavedDialogSaving}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
        onSaveAndLeave={saveAndLeave}
      />
    </div>
  );
}
