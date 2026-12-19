/* SPDX-License-Identifier: AGPL-3.0-only */
import { type FormEvent } from 'react';
import type { JournalEntry } from '../../api/client';
import Card from '../../components/Card';
import CustomFieldsSection from '../../components/CustomFieldsSection';
import Badge from '../../components/Badge';
import { formatDateTime } from '../../utils/dateTime';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import JournalTemplateInsert from '@/components/JournalTemplateInsert';
import { FieldCaption, getInputCls, INCIDENT_FIELD, type IncidentDetailState } from './incidentDetailShared';

export function IncidentDetailsCard({ d }: { d: IncidentDetailState }) {
  const { inc, readonly, fields, setField, resolutionCodes, customFields, setCustomFields } = d;
  const tIncidents = useTranslations('pages.incidents');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();
  if (!inc) return null;
  const inputCls = getInputCls(readonly);
  const showResolution = fields.status === 'resolved' || fields.status === 'closed'
    || inc.status === 'resolved' || inc.status === 'closed'
    || Boolean(inc.resolution_notes) || Boolean(inc.resolution_code_id);
  const codeOptions = resolutionCodes.filter(
    (c) => c.is_active || c.id === fields.resolutionCodeId,
  );
  const selectedCode = resolutionCodes.find((c) => c.id === fields.resolutionCodeId)
    || resolutionCodes.find((c) => c.id === (inc.resolution_code_id || ''));
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tIncidents('incidentDetails')}</h3>
      <div className="space-y-4">
        <div>
          <FieldCaption htmlFor={INCIDENT_FIELD.title} hasControl={!readonly} className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('title')}</FieldCaption>
          {readonly ? (
            <p className="text-sm font-medium text-gray-900">{inc.title}</p>
          ) : (
            <input id={INCIDENT_FIELD.title} name={INCIDENT_FIELD.title} type="text" value={fields.title} onChange={(e) => setField('title', e.target.value)} className={inputCls} />
          )}
        </div>
        <div>
          <FieldCaption htmlFor={INCIDENT_FIELD.description} hasControl={!readonly} className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('description')}</FieldCaption>
          {readonly ? (
            <p className="text-sm text-gray-900 whitespace-pre-wrap">{inc.description || tTable('emDash')}</p>
          ) : (
            <textarea id={INCIDENT_FIELD.description} name={INCIDENT_FIELD.description} value={fields.description} onChange={(e) => setField('description', e.target.value)} rows={4} className={`${inputCls} resize-none`} placeholder={tIncidents('describeIncident')} />
          )}
        </div>
        {showResolution && (
          <div>
            <FieldCaption htmlFor={INCIDENT_FIELD.resolutionCodeId} hasControl={!readonly} className="block text-xs font-medium text-gray-500 mb-1">{tIncidents('resolutionCode')}</FieldCaption>
            {readonly ? (
              <p className="text-sm text-gray-900">
                {selectedCode ? `${selectedCode.code} — ${selectedCode.label}` : (inc.resolution_code || tTable('emDash'))}
              </p>
            ) : (
              <select
                id={INCIDENT_FIELD.resolutionCodeId}
                name={INCIDENT_FIELD.resolutionCodeId}
                value={fields.resolutionCodeId}
                onChange={(e) => setField('resolutionCodeId', e.target.value)}
                className={inputCls}
              >
                <option value="">{tTable('emDash')}</option>
                {codeOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.label}</option>
                ))}
              </select>
            )}
          </div>
        )}
        {showResolution && (
          <div>
            <FieldCaption htmlFor={INCIDENT_FIELD.resolutionNotes} hasControl={!readonly} className="block text-xs font-medium text-gray-500 mb-1">{tIncidents('resolutionNotes')}</FieldCaption>
            {readonly ? (
              <p className="text-sm text-gray-900 whitespace-pre-wrap">{inc.resolution_notes || tTable('emDash')}</p>
            ) : (
              <textarea id={INCIDENT_FIELD.resolutionNotes} name={INCIDENT_FIELD.resolutionNotes} value={fields.resolutionNotes} onChange={(e) => setField('resolutionNotes', e.target.value)} rows={3} className={`${inputCls} resize-none`} placeholder={tIncidents('howResolved')} />
            )}
          </div>
        )}
        <CustomFieldsSection
          entityType="incident"
          section="details"
          values={customFields}
          onChange={setCustomFields}
          readonly={readonly}
        />
      </div>
    </Card>
  );
}

export function IncidentJournalCard({ d }: { d: IncidentDetailState }) {
  const {
    inc, user, isFulfiller, isClosed, miLocked, journal, journalLoading,
    journalContent, setJournalContent, journalType, setJournalType, journalVisible, setJournalVisible,
    handleAddJournal,
  } = d;
  const tIncidents = useTranslations('pages.incidents');
  const tStates = useTranslations('common.states');
  if (!inc) return null;
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tIncidents('activityJournal')}</h3>
      {(isFulfiller || inc.caller_id === user?.id) && !isClosed && !miLocked && (
        <JournalForm
          content={journalContent}
          type={journalType}
          visible={journalVisible}
          isFulfiller={isFulfiller}
          onSubmit={handleAddJournal}
          onContentChange={setJournalContent}
          onTypeChange={setJournalType}
          onVisibleChange={setJournalVisible}
        />
      )}
      <div className="space-y-3 divide-y divide-gray-50">
        {journalLoading ? (
          <p className="text-sm text-gray-500 text-center py-4">{tStates('loading')}</p>
        ) : (
          (isFulfiller ? journal : journal.filter((e) => e.is_customer_visible)).map((entry) => (
            <JournalEntryRow key={entry.id} entry={entry} isFulfiller={isFulfiller} />
          ))
        )}
        {!journalLoading && journal.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-4">{tIncidents('noActivity')}</p>
        )}
      </div>
    </Card>
  );
}

function JournalForm({
  content, type, visible, isFulfiller, onSubmit, onContentChange, onTypeChange, onVisibleChange,
}: {
  content: string;
  type: string;
  visible: boolean;
  isFulfiller: boolean;
  onSubmit: (e: FormEvent) => void;
  onContentChange: (v: string) => void;
  onTypeChange: (v: string) => void;
  onVisibleChange: (v: boolean) => void;
}) {
  const tIncidents = useTranslations('pages.incidents');
  const journalPlaceholder = isFulfiller ? tIncidents('journalForm.addCommentWorkNote') : tIncidents('journalForm.addComment');
  return (
    <form onSubmit={onSubmit} className="mb-4">
      <label htmlFor={INCIDENT_FIELD.journalContent} className="sr-only">
        {journalPlaceholder}
      </label>
      <textarea
        id={INCIDENT_FIELD.journalContent}
        name={INCIDENT_FIELD.journalContent}
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        placeholder={journalPlaceholder}
        rows={2}
        className="w-full px-3 py-2 border border-border rounded-lg bg-card text-sm text-foreground focus:ring-2 focus:ring-ring focus:border-ring outline-hidden resize-none"
      />
      {isFulfiller && (
        <JournalTemplateInsert content={content} onContentChange={onContentChange} />
      )}
      <div className="flex items-center gap-3 mt-2">
        {isFulfiller ? (
          <>
            <label htmlFor={INCIDENT_FIELD.journalType} className="sr-only">
              {tIncidents('journalForm.comment')}
            </label>
            <select
              id={INCIDENT_FIELD.journalType}
              name={INCIDENT_FIELD.journalType}
              value={type}
              onChange={(e) => onTypeChange(e.target.value)}
              className="rounded-sm border border-border bg-card px-2 py-1 text-xs text-foreground"
            >
              <option value="comment">{tIncidents('journalForm.comment')}</option>
              <option value="work_note">{tIncidents('journalForm.workNote')}</option>
            </select>
            <label htmlFor={INCIDENT_FIELD.journalVisible} className="flex items-center gap-1.5 text-xs text-gray-500">
              <input
                id={INCIDENT_FIELD.journalVisible}
                name={INCIDENT_FIELD.journalVisible}
                type="checkbox"
                checked={visible}
                onChange={(e) => onVisibleChange(e.target.checked)}
                className="rounded-sm"
              />
              {tIncidents('journalForm.customerVisible')}
            </label>
          </>
        ) : (
          <span className="text-xs text-gray-400">{tIncidents('journalForm.comment')}</span>
        )}
        <button type="submit" disabled={!content.trim()} className="ml-auto px-3 py-1 bg-primary text-primary-foreground rounded-sm text-xs font-medium hover:bg-primary/90 disabled:opacity-40">{tIncidents('journalForm.post')}</button>
      </div>
    </form>
  );
}

function JournalEntryRow({ entry, isFulfiller }: { entry: JournalEntry; isFulfiller: boolean }) {
  const tIncidents = useTranslations('pages.incidents');
  return (
    <div className="pt-3 first:pt-0">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-sm font-medium text-gray-900">{entry.author_name}</span>
        <Badge value={entry.entry_type} />
        {isFulfiller && !entry.is_customer_visible && (
          <span className="text-xs text-orange-500 font-medium">{tIncidents('journalForm.internal')}</span>
        )}
        <span className="text-xs text-gray-400 ml-auto">{formatDateTime(entry.created_at)}</span>
      </div>
      <p className="text-sm text-gray-700 whitespace-pre-wrap">{entry.content}</p>
    </div>
  );
}
