/* SPDX-License-Identifier: AGPL-3.0-only */
import CustomFieldsSection from '../../components/CustomFieldsSection';
import { SearchableDropdown } from '../../components/SearchableDropdown';
import type { ServiceListItem, CI, Problem } from '../../api/client';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import { getInputCls, INCIDENT_FIELD, type IncidentDetailState } from './incidentDetailShared';
import { IncidentCategoryFields } from './IncidentCategoryFields';

export function IncidentServiceContextCard({ d }: { d: IncidentDetailState }) {
  const {
    inc, readonly, fields, setField, requiredFieldMissing, services, ciOptions,
    problemOptions, selectedProblem, incidentCategories,
    customFields, setCustomFields,
  } = d;
  const tIncidents = useTranslations('pages.incidents');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();
  if (!inc) return null;
  const inputCls = getInputCls(readonly);
  return (
    <section>
      <h3 className="font-semibold text-gray-900 mb-4">{tIncidents('serviceCiContext')}</h3>
      <dl className="space-y-3 text-sm">
        <div>
          <dt id={`${INCIDENT_FIELD.serviceId}-label`} className={`mb-1 ${requiredFieldMissing.service_or_ci ? 'text-red-600' : 'text-gray-500'}`}>
            {fieldLabel('service')} <span className="text-red-500">*</span>
          </dt>
          <dd className="text-gray-900 mt-0.5">
            {readonly ? (
              inc.service_name || tTable('emDash')
            ) : (
              <SearchableDropdown<ServiceListItem>
                id={INCIDENT_FIELD.serviceId}
                name={INCIDENT_FIELD.serviceId}
                ariaLabel={fieldLabel('service')}
                items={services}
                selectedId={fields.serviceId}
                onSelect={(id) => setField('serviceId', id)}
                onClear={() => setField('serviceId', '')}
                getItemId={(s) => s.id}
                getDisplayText={(s) => s.name}
                fallbackDisplayText={inc.service_name || ''}
                placeholder={tIncidents('searchService')}
                renderItem={(s) => s.name}
              />
            )}
          </dd>
        </div>
        <div>
          <dt id={`${INCIDENT_FIELD.configurationItemId}-label`} className={`mb-1 ${requiredFieldMissing.service_or_ci ? 'text-red-600' : 'text-gray-500'}`}>
            {tIncidents('configurationItem')} <span className="text-red-500">*</span>
          </dt>
          <dd className="mt-0.5">
            {readonly ? (
              (inc.ci_display_name || inc.ci_name) ? (
                <a href={`/cmdb/${inc.configuration_item_id}`} className="text-primary font-medium hover:text-primary/80">
                  {inc.ci_display_name || inc.ci_name}
                </a>
              ) : tTable('emDash')
            ) : (
              <SearchableDropdown<CI>
                id={INCIDENT_FIELD.configurationItemId}
                name={INCIDENT_FIELD.configurationItemId}
                ariaLabel={tIncidents('configurationItem')}
                items={ciOptions}
                selectedId={fields.configurationItemId}
                onSelect={(id) => setField('configurationItemId', id)}
                onClear={() => setField('configurationItemId', '')}
                getItemId={(ci) => ci.id}
                getDisplayText={(ci) => ci.display_name || ci.name}
                fallbackDisplayText={inc.ci_display_name || inc.ci_name || ''}
                placeholder={tIncidents('searchCi')}
                renderItem={(ci) => ci.display_name || ci.name}
              />
            )}
          </dd>
        </div>
        <IncidentCategoryFields
          readonly={readonly}
          category={fields.category}
          subcategory={fields.subcategory}
          categoryId={fields.categoryId}
          legacyCategory={inc.category}
          legacySubcategory={inc.subcategory}
          incidentCategories={incidentCategories}
          inputCls={inputCls}
          selectCls={inputCls}
          setField={setField}
        />
        <div>
          <dt id={`${INCIDENT_FIELD.relatedProblemId}-label`} className="text-gray-500 mb-1">{tIncidents('relatedProblem')}</dt>
          <dd className="mt-0.5">
            {readonly ? (
              selectedProblem ? (
                <a href={`/problems/${selectedProblem.id}`} className="text-primary font-medium hover:text-primary/80">
                  {selectedProblem.number} - {selectedProblem.title}
                </a>
              ) : tTable('emDash')
            ) : (
              <SearchableDropdown<Problem>
                id={INCIDENT_FIELD.relatedProblemId}
                name={INCIDENT_FIELD.relatedProblemId}
                ariaLabel={tIncidents('relatedProblem')}
                items={problemOptions}
                selectedId={fields.relatedProblemId}
                onSelect={(id) => setField('relatedProblemId', id)}
                onClear={() => setField('relatedProblemId', '')}
                getItemId={(p) => p.id}
                getDisplayText={(p) => `${p.number} - ${p.title}`}
                placeholder={tIncidents('searchProblem')}
                renderItem={(p) => `${p.number} - ${p.title}`}
              />
            )}
          </dd>
        </div>
        <CustomFieldsSection
          entityType="incident"
          section="service"
          values={customFields}
          onChange={setCustomFields}
          readonly={readonly}
        />
      </dl>
    </section>
  );
}
