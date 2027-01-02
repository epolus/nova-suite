/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import PageHeader from '../../components/PageHeader';
import { RecordHeader } from '../../components/RecordHeader';
import Badge from '../../components/Badge';
import { Button } from '../../components/ui/button';
import Card from '../../components/Card';
import Spinner from '../../components/Spinner';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import { useCIDetail } from './useCIDetail';
import CiDetailsTab from './CiDetailsTab';
import CiRelatedWorkTab from './CiRelatedWorkTab';
import CiRelationshipsTab from './CiRelationshipsTab';
import CiHistoryTab from './CiHistoryTab';
import CiImpactTab from './CiImpactTab';
import EntityCustomFieldsCard from '../../components/EntityCustomFieldsCard';

export default function CIDetail() {
  const {
    id,
    guardNavigate,
    canEdit,
    ci,
    refNames,
    history,
    impact,
    relatedProblems,
    relatedIncidents,
    relatedChanges,
    linkedAssets,
    activeTab,
    setActiveTab,
    loading,
    loadError,
    prevId,
    nextId,
    navigateTo,
    unsavedDialogOpen,
    stayOnPage,
    leaveWithoutSaving,
    showRelForm,
    setShowRelForm,
    relSaving,
    relError,
    relForm,
    setRelForm,
    ciSearch,
    setCiSearch,
    ciSearchResults,
    ciSearching,
    selectedFlowEdgeId,
    setSelectedFlowEdgeId,
    handleAddRelationship,
    handleDeleteRelationship,
    cancelRelForm,
  } = useCIDetail();

  const tCmdb = useTranslations('pages.cmdb');
  const tActions = useTranslations('common.actions');
  const tRecords = useTranslations('common.records');

  if (loading) return <Spinner />;
  if (!ci) {
    return (
      <>
        <PageHeader title={tCmdb('notFoundTitle')} description={tCmdb('notFoundDescription')} />
        <Card>
          <p className="text-sm text-gray-700 mb-4">
            {loadError || tCmdb('notFoundMessage')}
          </p>
          <button
            type="button"
            onClick={() => guardNavigate('/cmdb')}
            className="text-primary text-sm font-medium hover:text-primary/80"
          >
            &larr; {tCmdb('backToCmdb')}
          </button>
        </Card>
      </>
    );
  }

  const relatedCount = relatedProblems.length + relatedIncidents.length + relatedChanges.length;
  const tabs = [
    { key: 'details' as const, label: tCmdb('tabs.details') },
    { key: 'related' as const, label: tCmdb('tabs.related', { count: relatedCount }) },
    { key: 'relationships' as const, label: tCmdb('tabs.relationships', { count: ci.relationships.outgoing.length + ci.relationships.incoming.length }) },
    { key: 'history' as const, label: tCmdb('tabs.history', { count: history.length }) },
    { key: 'impact' as const, label: tCmdb('tabs.impact', { count: impact.length }) },
  ];

  return (
    <>
      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
      />
      <RecordHeader
        onBack={() => guardNavigate('/cmdb')}
        backLabel={tCmdb('backToCmdb')}
        eyebrow={tRecords('configurationItem')}
        number={ci.name}
        title={ci.display_name || ci.name}
        meta={
          <>
            <Badge value={ci.status} />
            {ci.class_display_name ? <span>{ci.class_display_name}</span> : null}
            {ci.assigned_to_name ? <span>{ci.assigned_to_name}</span> : null}
          </>
        }
        primary={canEdit ? (
          <Button type="button" onClick={() => guardNavigate(`/cmdb/${id}/edit`)}>
            {tActions('edit')}
          </Button>
        ) : undefined}
        icons={(prevId || nextId) ? (
          <>
            <Button type="button" size="icon" variant="outline" disabled={!prevId} title={tCmdb('previousCi')} aria-label={tCmdb('previousCi')} onClick={() => prevId && navigateTo(prevId)}>&#8592;</Button>
            <Button type="button" size="icon" variant="outline" disabled={!nextId} title={tCmdb('nextCi')} aria-label={tCmdb('nextCi')} onClick={() => nextId && navigateTo(nextId)}>&#8594;</Button>
          </>
        ) : undefined}
      />

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-gray-200">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'details' && (
        <>
          <CiDetailsTab
            ci={ci}
            refNames={refNames}
            linkedAssets={linkedAssets}
          />
          {id && (
            <div className="mt-6">
              <EntityCustomFieldsCard
                entityType="configuration_item"
                entityId={id}
                section="general"
                canEdit={canEdit}
              />
            </div>
          )}
        </>
      )}

      {activeTab === 'related' && id && (
        <CiRelatedWorkTab
          ciId={id}
          relatedProblems={relatedProblems}
          relatedIncidents={relatedIncidents}
          relatedChanges={relatedChanges}
        />
      )}

      {activeTab === 'relationships' && (
        <CiRelationshipsTab
          ci={ci}
          canEdit={canEdit}
          selectedFlowEdgeId={selectedFlowEdgeId}
          setSelectedFlowEdgeId={setSelectedFlowEdgeId}
          handleDeleteRelationship={handleDeleteRelationship}
          showRelForm={showRelForm}
          setShowRelForm={setShowRelForm}
          relError={relError}
          relForm={relForm}
          setRelForm={setRelForm}
          ciSearch={ciSearch}
          setCiSearch={setCiSearch}
          ciSearchResults={ciSearchResults}
          ciSearching={ciSearching}
          relSaving={relSaving}
          handleAddRelationship={handleAddRelationship}
          cancelRelForm={cancelRelForm}
        />
      )}

      {activeTab === 'history' && <CiHistoryTab history={history} />}

      {activeTab === 'impact' && <CiImpactTab impact={impact} ci={ci} />}
    </>
  );
}
