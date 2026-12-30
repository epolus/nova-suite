/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { admin, cmdb, type AssignmentGroupItem, type CI, type ServiceAdminItem } from '../../api/client';
import { useInvalidateReferenceData } from '../../hooks/queries';
import MasterDataPage, { type ColumnDef, type FieldDef } from './MasterDataPage';

const CREATE_CI = '__create__';

function servicePayload(data: Record<string, unknown>) {
  const cmdbCiId = typeof data.cmdb_ci_id === 'string' ? data.cmdb_ci_id : '';
  return {
    name: String(data.name ?? ''),
    description: typeof data.description === 'string' ? data.description : undefined,
    assignment_group_id: typeof data.assignment_group_id === 'string' && data.assignment_group_id
      ? data.assignment_group_id
      : null,
    is_active: typeof data.is_active === 'boolean' ? data.is_active : undefined,
    cmdb_ci_id: cmdbCiId && cmdbCiId !== CREATE_CI ? cmdbCiId : null,
    create_cmdb_ci: cmdbCiId === CREATE_CI,
  };
}

export default function ServicesPage() {
  const t = useTranslations('pages.admin.services');
  const tFields = useTranslations('common.fields');
  const tTable = useTranslations('common.table');
  const invalidateReference = useInvalidateReferenceData();
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [serviceCis, setServiceCis] = useState<CI[]>([]);
  const onAfterMutate = useCallback(() => {
    void invalidateReference.incidentServices();
  }, [invalidateReference]);

  useEffect(() => {
    admin.assignmentGroups().then((res) => setGroups(res.assignment_groups)).catch(() => {});
    cmdb.items({ class: 'business_service', include_descendants: 'true', context: 'picker' }, 1, 100)
      .then((res) => setServiceCis(res.items))
      .catch(() => setServiceCis([]));
  }, []);

  const columns = useMemo((): ColumnDef<ServiceAdminItem>[] => [
    {
      key: 'name',
      label: tFields('name'),
      sortable: true,
      render: (s) => <span className="font-medium text-gray-900">{s.name}</span>,
    },
    {
      key: 'description',
      label: tFields('description'),
      sortable: true,
      render: (s) => <span className="text-gray-500">{s.description || tTable('emDash')}</span>,
      className: 'max-w-xs truncate',
    },
    {
      key: 'cmdb_ci_display_name',
      label: t('cmdbCi'),
      sortable: true,
      render: (s) => s.cmdb_ci_id ? (
        <Link to={`/cmdb/${s.cmdb_ci_id}`} className="text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
          {s.cmdb_ci_display_name || s.cmdb_ci_name}
        </Link>
      ) : <span className="text-gray-500">{tTable('emDash')}</span>,
    },
  ], [t, tFields, tTable]);

  const fields = useMemo((): FieldDef[] => [
    { key: 'name', label: tFields('name'), type: 'text', required: true, placeholder: t('placeholderName') },
    { key: 'description', label: tFields('description'), type: 'textarea', placeholder: t('placeholderDescription') },
    {
      key: 'assignment_group_id',
      label: tFields('assignmentGroup'),
      type: 'select',
      options: [{ value: '', label: tTable('emDash') }, ...groups.map((g) => ({ value: g.id, label: g.name }))],
    },
    {
      key: 'cmdb_ci_id',
      label: t('cmdbCi'),
      type: 'select',
      options: [
        { value: '', label: tTable('emDash') },
        { value: CREATE_CI, label: t('createMatchingCi') },
        ...serviceCis.map((ci) => ({ value: ci.id, label: ci.display_name || ci.name })),
      ],
    },
  ], [t, tFields, tTable, groups, serviceCis]);

  const fetchItems = useCallback(async () => {
    const res = await admin.services();
    return res.services;
  }, []);

  return (
    <MasterDataPage<ServiceAdminItem>
      title={t('title')}
      description={t('description')}
      storageKey="admin_services"
      columns={columns}
      fields={fields}
      fetchItems={fetchItems}
      createItem={(data) => admin.createService(servicePayload(data))}
      updateItem={(id, data) => admin.updateService(id, servicePayload(data))}
      getDefaults={(item) => ({
        name: item?.name ?? '',
        description: item?.description ?? '',
        assignment_group_id: item?.assignment_group_id ?? '',
        cmdb_ci_id: item?.cmdb_ci_id ?? '',
      })}
      searchFilter={(item, q) =>
        item.name.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.cmdb_ci_name?.toLowerCase().includes(q) ?? false)
      }
      onAfterMutate={onAfterMutate}
    />
  );
}
