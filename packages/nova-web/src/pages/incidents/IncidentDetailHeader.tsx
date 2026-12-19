/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { majorIncidents as majorIncidentsApi } from '../../api/client';
import { useInvalidateMajorIncidents } from '../../hooks/queries';
import Badge from '../../components/Badge';
import { RecordHeader } from '../../components/RecordHeader';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { canCreateMajorIncidentRecord } from '../../utils/roles';
import { usePriorityLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { IncidentDetailState } from './incidentDetailShared';
import { IncidentMajorLinkCard } from './IncidentMajorLinkCard';
import { IncidentSummaryCard } from './incidentFormCards';

export function IncidentDetailHeader({ d }: { d: IncidentDetailState }) {
  const {
    inc, user, navigate,
    isResolved, isFulfiller, isCaller, isClosed, isAdmin, readonly, saving,
    fields, setField, handleUpdate, handleReopen, handleCancel, handleCallerClose, setKbResolveOpen,
    prevId, nextId, goTo, intelligenceOpen, setIntelligenceOpen,
  } = d;
  const tIncidents = useTranslations('pages.incidents');
  const tActions = useTranslations('common.actions');
  const tMaster = useTranslations('common.masterData');
  const tRecords = useTranslations('common.records');
  const priorityLabel = usePriorityLabel();

  const [declareMajorBusy, setDeclareMajorBusy] = useState(false);
  const [declareMajorErr, setDeclareMajorErr] = useState('');
  const invalidateMajorIncidents = useInvalidateMajorIncidents();

  if (!inc) return null;

  const handleDeclareMajor = async () => {
    if (!inc) return;
    setDeclareMajorErr('');
    setDeclareMajorBusy(true);
    try {
      const res = await majorIncidentsApi.create({
        title: inc.title,
        description: inc.description ?? undefined,
        priority: (inc.priority <= 2 ? inc.priority : 2) as 1 | 2,
        impact: inc.impact as 'low' | 'medium' | 'high',
        urgency: inc.urgency as 'low' | 'medium' | 'high',
        primary_incident_id: inc.id,
        affected_service_ids: inc.service_id ? [inc.service_id] : [],
      });
      const mid = (res.major_incident as { id: string }).id;
      invalidateMajorIncidents.summaries();
      navigate(`/major-incidents/${mid}`);
    } catch (err: unknown) {
      setDeclareMajorErr(err instanceof Error ? err.message : tIncidents('promoteFailed'));
    } finally {
      setDeclareMajorBusy(false);
    }
  };

  const linkedMajor = inc.linked_major_incidents ?? [];
  const promEligible = inc.priority <= 2 || (inc.impact === 'high' && inc.urgency === 'high');
  const showPromoteButton = canCreateMajorIncidentRecord(user?.roles)
    && !isClosed
    && !isResolved
    && linkedMajor.length === 0
    && promEligible;

  return (
    <>
      <RecordHeader
        backTo="/incidents"
        backLabel={tIncidents('backToList')}
        eyebrow={tRecords('incident')}
        number={inc.number}
        title={inc.title}
        meta={
          <>
            <Badge value={fields.status || inc.status} />
            <span>{priorityLabel(inc.priority)}</span>
          </>
        }
        details={<IncidentSummaryCard d={d} />}
        secondary={
          <>
            {showPromoteButton && (
              <Button type="button" variant="warning" onClick={handleDeclareMajor} disabled={declareMajorBusy}>
                {declareMajorBusy ? tIncidents('promoting') : tIncidents('promoteToMajor')}
              </Button>
            )}
            {((isResolved && (isFulfiller || isCaller)) || (isClosed && isAdmin)) && (
              <Button type="button" onClick={handleReopen} disabled={saving} variant="warning">
                {tIncidents('reopenIncident')}
              </Button>
            )}
            {isResolved && isCaller && (
              <Button type="button" onClick={handleCallerClose} disabled={saving} variant="outline">
                {tIncidents('closeIncident')}
              </Button>
            )}
            {!isClosed && isCaller && !isResolved && (
              <Button type="button" onClick={handleCancel} disabled={saving} variant="outline">
                {tIncidents('cancelIncident')}
              </Button>
            )}
            {!readonly && !isClosed && !isResolved && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (fields.status === 'pending') {
                    setField('status', inc.status === 'pending' ? 'in_progress' : inc.status);
                    setField('pendingReason', '');
                  } else {
                    setField('status', 'pending');
                  }
                }}
              >
                {fields.status === 'pending' ? tIncidents('undoPending') : tIncidents('setPending')}
              </Button>
            )}
            {!readonly && !isClosed && !isResolved && (
              <Button type="button" variant="outline" onClick={() => setField('status', 'resolved')}>
                {tActions('resolve')}
              </Button>
            )}
            {!readonly && !isClosed && !isResolved && (
              <Button type="button" variant="outline" onClick={() => setKbResolveOpen(true)}>
                {tIncidents('resolveWithKb')}
              </Button>
            )}
          </>
        }
        primary={!readonly ? (
          <Button type="button" onClick={handleUpdate} disabled={saving}>
            {saving ? tActions('saving') : tMaster('saveChanges')}
          </Button>
        ) : undefined}
        icons={
          <>
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline">
                  {tIncidents('majorIncident')}
                  {linkedMajor.length > 0 ? ` (${linkedMajor.length})` : ''}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[28rem] p-2">
                <IncidentMajorLinkCard d={d} />
              </PopoverContent>
            </Popover>
            <Button type="button" size="icon" variant="outline" onClick={() => prevId && goTo(prevId)} disabled={!prevId} title={tIncidents('previousIncident')} aria-label={tIncidents('previousIncident')}>&#8592;</Button>
            <Button type="button" size="icon" variant="outline" onClick={() => nextId && goTo(nextId)} disabled={!nextId} title={tIncidents('nextIncident')} aria-label={tIncidents('nextIncident')}>&#8594;</Button>
            <Button type="button" variant="outline" onClick={() => setIntelligenceOpen((prev) => !prev)} title={intelligenceOpen ? tIncidents('hideIntelligentSidebar') : tIncidents('showIntelligentSidebar')}>
              {intelligenceOpen ? tIncidents('hideInsights') : tIncidents('showInsights')}
            </Button>
          </>
        }
      />

      {declareMajorErr && (
        <div className="mb-4 px-4 py-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-800 font-medium">
          {declareMajorErr}
        </div>
      )}
    </>
  );
}
