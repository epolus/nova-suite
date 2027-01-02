/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { customFields, type CustomFieldEntityType } from '../api/client';
import Card from './Card';
import CustomFieldsSection from './CustomFieldsSection';
import { Button } from './ui/button';
import { resolveCustomFieldSection, type CustomFieldSection } from './customFieldSections';

export default function EntityCustomFieldsCard({
  entityType,
  entityId,
  section,
  canEdit,
}: {
  entityType: CustomFieldEntityType;
  entityId: string;
  section: CustomFieldSection;
  canEdit: boolean;
}) {
  const t = useTranslations('components.customFields');
  const tActions = useTranslations('common.actions');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [baseline, setBaseline] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const { data: definitions } = useQuery({
    queryKey: ['custom-fields', entityType],
    queryFn: () => customFields.definitions(entityType).then((r) => r.definitions),
  });
  const hasFields = useMemo(
    () => (definitions || []).some((d) => d.is_active && resolveCustomFieldSection(d) === section),
    [definitions, section],
  );

  useEffect(() => {
    let cancelled = false;
    customFields.values(entityType, entityId)
      .then((res) => {
        if (cancelled) return;
        setValues(res.custom_fields || {});
        setBaseline(res.custom_fields || {});
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      });
    return () => { cancelled = true; };
  }, [entityId, entityType, t]);

  if (!hasFields) return null;

  const dirty = JSON.stringify(values) !== JSON.stringify(baseline);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await customFields.saveValues(entityType, entityId, values);
      setValues(res.custom_fields || {});
      setBaseline(res.custom_fields || {});
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="font-semibold text-gray-900">{t('title')}</h3>
        {canEdit && loaded && dirty && (
          <Button size="sm" onClick={() => { void save(); }} disabled={saving}>
            {saving ? tActions('saving') : tActions('save')}
          </Button>
        )}
      </div>
      {error && <p className="mb-3 text-sm text-red-700">{error}</p>}
      <CustomFieldsSection
        entityType={entityType}
        section={section}
        values={values}
        onChange={setValues}
        readonly={!canEdit}
      />
    </Card>
  );
}
