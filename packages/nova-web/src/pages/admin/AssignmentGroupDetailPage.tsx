/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  admin,
  auth,
  type AssignmentGroupItem,
  type CostCenterItem,
  type ProcessItem,
  type RoleItem,
  type UserListItem,
} from '../../api/client';
import { useInvalidateReferenceData } from '../../hooks/queries';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import Spinner from '../../components/Spinner';
import { sortAssignmentGroups } from './assignment-groups/groupListSort';
import { AssignmentGroupDetailForm } from './assignment-groups/AssignmentGroupDetailForm';
import { loadUsersWithSelected } from '../../utils/mergeUsers';

function parseOlaHours(value: string): number | null | 'invalid' {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const hours = Number(trimmed);
  if (hours < 1 || hours > 8760) return 'invalid';
  return hours;
}

export default function AssignmentGroupDetailPage() {
  const t = useTranslations('pages.admin.assignmentGroupDetail');
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const location = useLocation();
  const invalidateReference = useInvalidateReferenceData();

  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenterItem[]>([]);
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const listParams = useMemo<Record<string, string>>(
    () => (location.state as { listParams?: Record<string, string> } | null)?.listParams || {},
    [location.state],
  );
  const activeFilter = listParams.active || 'all';
  const sortBy = listParams.sort_by || '';
  const sortDir = listParams.sort_dir === 'asc' ? 'asc' : 'desc';
  const search = (listParams.search || '').toLowerCase();
  const colFilters = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [key, val] of Object.entries(listParams)) {
      if (key.startsWith('cf.') && val) map[key.slice(3)] = val;
    }
    return map;
  }, [listParams]);

  const fetchGroupData = useCallback(() => {
    return Promise.allSettled([
      admin.assignmentGroups(),
      admin.costCenters(),
      admin.processes(),
      admin.roles(),
    ]).then(([agRes, ccRes, pRes, rolesRes]) => {
      setLoadError('');
      if (agRes.status === 'fulfilled') {
        setGroups(agRes.value.assignment_groups);
      } else {
        setGroups([]);
        setLoadError(agRes.reason instanceof Error ? agRes.reason.message : t('loadFailed'));
      }

      if (ccRes.status === 'fulfilled') setCostCenters(ccRes.value.cost_centers);
      else setCostCenters([]);

      if (pRes.status === 'fulfilled') setProcesses(pRes.value.processes);
      else setProcesses([]);

      if (rolesRes.status === 'fulfilled') setRoles(rolesRes.value.roles);
      else setRoles([]);
    }).catch((err) => {
      setLoadError(err instanceof Error ? err.message : t('loadDataFailed'));
    }).finally(() => {
      setLoading(false);
    });
  }, [t]);

  const load = useCallback(() => {
    setLoading(true);
    return fetchGroupData();
  }, [fetchGroupData]);

  useEffect(() => {
    void fetchGroupData();
  }, [fetchGroupData]);

  const sorted = useMemo(
    () => sortAssignmentGroups(groups, { activeFilter, search, colFilters, sortBy, sortDir }),
    [groups, activeFilter, search, colFilters, sortBy, sortDir],
  );

  const currentGroup = useMemo(() => {
    if (isNew || !id) return null;
    return groups.find((g) => g.id === id) || null;
  }, [isNew, id, groups]);

  const navInfo = useMemo(() => {
    if (isNew || !currentGroup) return { prev: null, next: null };
    const idx = sorted.findIndex((g) => g.id === currentGroup.id);
    return {
      prev: idx > 0 ? sorted[idx - 1]!.id : null,
      next: idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1]!.id : null,
    };
  }, [isNew, currentGroup, sorted]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [managerId, setManagerId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [parentGroupId, setParentGroupId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [processIds, setProcessIds] = useState<string[]>([]);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [olaResponseHours, setOlaResponseHours] = useState('');
  const [olaResolutionHours, setOlaResolutionHours] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [memberQuery, setMemberQuery] = useState('');

  useEffect(() => {
    const handle = window.setTimeout(() => {
      loadUsersWithSelected(auth.users, { q: memberQuery, ids: memberIds, limit: 20 })
        .then((rows) => {
          const q = memberQuery.trim().toLowerCase();
          setUsers(q
            ? rows.filter((user) =>
              `${user.display_name} ${user.email}`.toLowerCase().includes(q),
            )
            : rows);
        })
        .catch(() => setUsers([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [memberIds, memberQuery]);

  const syncKey = isNew ? 'new' : (currentGroup?.id ?? null);
  const [prevSyncKey, setPrevSyncKey] = useState<string | null | undefined>(undefined);
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (isNew || !currentGroup) {
      setName('');
      setDescription('');
      setManagerId('');
      setCostCenterId('');
      setParentGroupId('');
      setIsActive(true);
      setMemberIds([]);
      setProcessIds([]);
      setRoleIds([]);
      setOlaResponseHours('');
      setOlaResolutionHours('');
    } else {
      setName(currentGroup.name ?? '');
      setDescription(currentGroup.description ?? '');
      setManagerId(currentGroup.manager_id ?? '');
      setCostCenterId(currentGroup.cost_center_id ?? '');
      setParentGroupId(currentGroup.parent_group_id ?? '');
      setIsActive(currentGroup.is_active ?? true);
      setMemberIds(currentGroup.members?.map((m) => m.id) ?? []);
      setProcessIds(currentGroup.processes?.map((p) => p.id) ?? []);
      setRoleIds(currentGroup.roles?.map((r) => r.id) ?? []);
      setOlaResponseHours(currentGroup.ola_response_hours == null ? '' : String(currentGroup.ola_response_hours));
      setOlaResolutionHours(currentGroup.ola_resolution_hours == null ? '' : String(currentGroup.ola_resolution_hours));
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isNew) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft' && navInfo.prev) navigate(`/admin/assignment-groups/${navInfo.prev}`, { state: location.state });
      if (e.key === 'ArrowRight' && navInfo.next) navigate(`/admin/assignment-groups/${navInfo.next}`, { state: location.state });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNew, navInfo.prev, navInfo.next, navigate, location.state]);

  const toggleMember = (uid: string) => {
    setMemberIds((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const toggleProcess = (pid: string) => {
    setProcessIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
  };

  const toggleRole = (rid: string) => {
    setRoleIds((prev) => (prev.includes(rid) ? prev.filter((id) => id !== rid) : [...prev, rid]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const olaResponse = parseOlaHours(olaResponseHours);
    const olaResolution = parseOlaHours(olaResolutionHours);
    if (olaResponse === 'invalid' || olaResolution === 'invalid') {
      setError(t('invalidOlaHours'));
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name,
        description: description || undefined,
        manager_id: managerId || null,
        cost_center_id: costCenterId || null,
        parent_group_id: parentGroupId || null,
        member_ids: memberIds,
        process_ids: processIds,
        role_ids: roleIds,
        ola_response_hours: olaResponse,
        ola_resolution_hours: olaResolution,
        ...(isNew ? {} : { is_active: isActive }),
      };
      if (isNew) {
        const created = await admin.createAssignmentGroup(payload);
        await load();
        navigate(`/admin/assignment-groups/${created.id}`, { replace: true, state: location.state });
      } else if (currentGroup) {
        await admin.updateAssignmentGroup(currentGroup.id, payload);
        await load();
      }
      invalidateReference.assignmentGroups();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('errorOccurred'));
      setSaving(false);
      return;
    }
    setSaving(false);
  };

  if (loading) return <Spinner />;
  if (loadError) {
    return (
      <>
        <PageHeader title={t('title')} />
        <Card>
          <p className="text-sm text-red-700">{loadError}</p>
        </Card>
      </>
    );
  }
  if (!isNew && !currentGroup) {
    return (
      <>
        <PageHeader title={t('notFoundTitle')} />
        <Card>
          <p className="text-sm text-gray-600">{t('notFoundMessage')}</p>
        </Card>
      </>
    );
  }

  const otherGroups = groups.filter((g) => g.id !== currentGroup?.id);

  return (
    <>
      <PageHeader
        title={isNew ? t('createTitle') : t('editTitle')}
        description={!isNew && (navInfo.prev || navInfo.next) ? t('navigateRecords') : undefined}
        action={
          <div className="flex items-center gap-2">
            {!isNew && (
              <>
                <button
                  type="button"
                  disabled={!navInfo.prev}
                  onClick={() => navInfo.prev && navigate(`/admin/assignment-groups/${navInfo.prev}`, { state: location.state })}
                  className="p-2 border border-gray-200 rounded-lg text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed"
                  title={t('previousGroup')}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={!navInfo.next}
                  onClick={() => navInfo.next && navigate(`/admin/assignment-groups/${navInfo.next}`, { state: location.state })}
                  className="p-2 border border-gray-200 rounded-lg text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed"
                  title={t('nextGroup')}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => navigate('/admin/assignment-groups')}
              className="px-4 py-2 border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {t('backToList')}
            </button>
          </div>
        }
      />

      <Card className="max-w-5xl">
        <AssignmentGroupDetailForm
          isNew={isNew}
          error={error}
          name={name}
          setName={setName}
          description={description}
          setDescription={setDescription}
          olaResponseHours={olaResponseHours}
          setOlaResponseHours={setOlaResponseHours}
          olaResolutionHours={olaResolutionHours}
          setOlaResolutionHours={setOlaResolutionHours}
          managerId={managerId}
          setManagerId={setManagerId}
          costCenterId={costCenterId}
          setCostCenterId={setCostCenterId}
          parentGroupId={parentGroupId}
          setParentGroupId={setParentGroupId}
          memberQuery={memberQuery}
          setMemberQuery={setMemberQuery}
          users={users}
          memberIds={memberIds}
          onToggleMember={toggleMember}
          processes={processes}
          processIds={processIds}
          onToggleProcess={toggleProcess}
          roles={roles}
          roleIds={roleIds}
          onToggleRole={toggleRole}
          isActive={isActive}
          setIsActive={setIsActive}
          costCenters={costCenters}
          otherGroups={otherGroups}
          saving={saving}
          onCancel={() => navigate('/admin/assignment-groups')}
          onSubmit={handleSubmit}
        />
      </Card>
    </>
  );
}
