/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useLocation } from 'react-router';
import { cmdb, auth, admin, problems, incidents, assets, changes } from '../../api/client';
import type { CI, CIClass, CIRelationship, CIHistoryEntry, ImpactedCI, Problem, Incident, Asset } from '../../api/client';
import type { RelatedChange } from './CiRelatedWorkTab';
import { useAuth } from '../../context/AuthContext';
import { canManageConfigurationItems } from '../../utils/roles';
import { useTranslations } from 'use-intl';
import { resolveClassAttrs } from './cmdbHelpers';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

export const RELATIONSHIP_VALUES = [
  'depends_on',
  'used_by',
  'runs_on',
  'connected_to',
  'part_of',
  'manages',
] as const;

export type CIData = CI & { relationships: { outgoing: CIRelationship[]; incoming: CIRelationship[] } };

export type RelForm = { target: string; type: string; notes: string; direction: 'outgoing' | 'incoming' };

export function useCIDetail() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const canEdit = canManageConfigurationItems(user?.roles);
  const tCmdb = useTranslations('pages.cmdb');

  const listParams = useMemo<Record<string, string>>(
    () => (location.state as { listParams?: Record<string, string> })?.listParams || {},
    [location.state],
  );

  const [ci, setCi] = useState<CIData | null>(null);
  const [, setClasses] = useState<CIClass[]>([]);
  const [refNames, setRefNames] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<CIHistoryEntry[]>([]);
  const [impact, setImpact] = useState<ImpactedCI[]>([]);
  const [relatedProblems, setRelatedProblems] = useState<Problem[]>([]);
  const [relatedIncidents, setRelatedIncidents] = useState<Incident[]>([]);
  const [relatedChanges, setRelatedChanges] = useState<RelatedChange[]>([]);
  const [linkedAssets, setLinkedAssets] = useState<Asset[]>([]);
  const [activeTab, setActiveTab] = useState<'details' | 'related' | 'relationships' | 'history' | 'impact'>('details');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [prevId, setPrevId] = useState<string | null>(null);
  const [nextId, setNextId] = useState<string | null>(null);

  const loadCi = useCallback((ciId: string) => {
    setLoading(true);
    setLoadError('');
    Promise.all([
      cmdb.item(ciId),
      cmdb.itemHistory(ciId),
      cmdb.impact(ciId),
      cmdb.classes(),
      cmdb.nav(ciId, listParams),
      problems.byCi(ciId).catch(() => ({ problems: [] as Problem[] })),
      incidents.byCi(ciId).catch(() => ({ incidents: [] as Incident[] })),
      changes.byCi(ciId).catch(() => ({ changes: [] as RelatedChange[] })),
      assets.list({ linked_ci_id: ciId }).catch(() => ({ assets: [] as Asset[] })),
    ]).then(async ([ciRes, histRes, impactRes, classRes, navRes, problemRes, incidentRes, changeRes, assetRes]) => {
      setPrevId(navRes.prev_id);
      setNextId(navRes.next_id);
      setCi(ciRes);
      setHistory(histRes.history);
      setImpact(impactRes.impacted_items);
      setClasses(classRes.classes);
      setRelatedProblems(problemRes.problems);
      setRelatedIncidents(incidentRes.incidents);
      setRelatedChanges(changeRes.changes);
      setLinkedAssets(assetRes.assets);

      // Resolve reference attributes to display names
      const allAttrs = resolveClassAttrs(ciRes.class_id, classRes.classes);
      const refAttrs = Object.entries(allAttrs).filter(([, v]) => v.type === 'reference' && v.reference_table);
      if (refAttrs.length > 0) {
        const neededTables = new Set(refAttrs.map(([, v]) => v.reference_table!));
        const lookups: Record<string, Record<string, string>> = {};

        if (neededTables.has('users')) {
          try {
            const ids = refAttrs
              .filter(([, def]) => def.reference_table === 'users')
              .map(([key]) => String(ciRes.attributes[key] || ''))
              .filter(Boolean);
            const res = ids.length ? await auth.users({ ids }) : { users: [] };
            const map: Record<string, string> = {};
            for (const u of res.users) map[u.id] = u.display_name || u.email;
            lookups.users = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('assignment_groups')) {
          try {
            const res = await admin.assignmentGroups();
            const map: Record<string, string> = {};
            for (const g of res.assignment_groups) map[g.id] = g.name;
            lookups.assignment_groups = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('departments')) {
          try {
            const res = await admin.departments();
            const map: Record<string, string> = {};
            for (const d of res.departments) map[d.id] = d.name;
            lookups.departments = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('cost_centers')) {
          try {
            const res = await admin.costCenters();
            const map: Record<string, string> = {};
            for (const c of res.cost_centers) map[c.id] = `${c.code} – ${c.name}`;
            lookups.cost_centers = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('services')) {
          try {
            const res = await admin.services();
            const map: Record<string, string> = {};
            for (const s of res.services) map[s.id] = s.name;
            lookups.services = map;
          } catch { /* ignore */ }
        }

        const names: Record<string, string> = {};
        for (const [attrKey, attrDef] of refAttrs) {
          const val = String(ciRes.attributes[attrKey] || '');
          const table = attrDef.reference_table;
          if (val && table && lookups[table]) {
            names[attrKey] = lookups[table]![val] || val;
          }
        }
        setRefNames(names);
      } else {
        setRefNames({});
      }
    })
      .catch((err: unknown) => {
        setCi(null);
        setHistory([]);
        setImpact([]);
        setClasses([]);
        setRelatedProblems([]);
        setRelatedIncidents([]);
        setRelatedChanges([]);
        setRefNames({});
        setPrevId(null);
        setNextId(null);
        setLoadError(err instanceof Error ? err.message : tCmdb('loadFailed'));
      })
      .finally(() => setLoading(false));
  }, [listParams, tCmdb]);

  const [prevFetchId, setPrevFetchId] = useState(id);
  if (id !== prevFetchId) {
    setPrevFetchId(id);
    setLoading(true);
    setLoadError('');
    setCi(null);
  }

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    Promise.all([
      cmdb.item(id),
      cmdb.itemHistory(id),
      cmdb.impact(id),
      cmdb.classes(),
      cmdb.nav(id, listParams),
      problems.byCi(id).catch(() => ({ problems: [] as Problem[] })),
      incidents.byCi(id).catch(() => ({ incidents: [] as Incident[] })),
      changes.byCi(id).catch(() => ({ changes: [] as RelatedChange[] })),
      assets.list({ linked_ci_id: id }).catch(() => ({ assets: [] as Asset[] })),
    ]).then(async ([ciRes, histRes, impactRes, classRes, navRes, problemRes, incidentRes, changeRes, assetRes]) => {
      if (cancelled) return;
      setPrevId(navRes.prev_id);
      setNextId(navRes.next_id);
      setCi(ciRes);
      setHistory(histRes.history);
      setImpact(impactRes.impacted_items);
      setClasses(classRes.classes);
      setRelatedProblems(problemRes.problems);
      setRelatedIncidents(incidentRes.incidents);
      setRelatedChanges(changeRes.changes);
      setLinkedAssets(assetRes.assets);

      const allAttrs = resolveClassAttrs(ciRes.class_id, classRes.classes);
      const refAttrs = Object.entries(allAttrs).filter(([, v]) => v.type === 'reference' && v.reference_table);
      if (refAttrs.length > 0) {
        const neededTables = new Set(refAttrs.map(([, v]) => v.reference_table!));
        const lookups: Record<string, Record<string, string>> = {};

        if (neededTables.has('users')) {
          try {
            const ids = refAttrs
              .filter(([, def]) => def.reference_table === 'users')
              .map(([key]) => String(ciRes.attributes[key] || ''))
              .filter(Boolean);
            const res = ids.length ? await auth.users({ ids }) : { users: [] };
            const map: Record<string, string> = {};
            for (const u of res.users) map[u.id] = u.display_name || u.email;
            lookups.users = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('assignment_groups')) {
          try {
            const res = await admin.assignmentGroups();
            const map: Record<string, string> = {};
            for (const g of res.assignment_groups) map[g.id] = g.name;
            lookups.assignment_groups = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('departments')) {
          try {
            const res = await admin.departments();
            const map: Record<string, string> = {};
            for (const d of res.departments) map[d.id] = d.name;
            lookups.departments = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('cost_centers')) {
          try {
            const res = await admin.costCenters();
            const map: Record<string, string> = {};
            for (const c of res.cost_centers) map[c.id] = `${c.code} – ${c.name}`;
            lookups.cost_centers = map;
          } catch { /* ignore */ }
        }
        if (neededTables.has('services')) {
          try {
            const res = await admin.services();
            const map: Record<string, string> = {};
            for (const s of res.services) map[s.id] = s.name;
            lookups.services = map;
          } catch { /* ignore */ }
        }
        if (cancelled) return;

        const names: Record<string, string> = {};
        for (const [attrKey, attrDef] of refAttrs) {
          const val = String(ciRes.attributes[attrKey] || '');
          const table = attrDef.reference_table;
          if (val && table && lookups[table]) {
            names[attrKey] = lookups[table]![val] || val;
          }
        }
        setRefNames(names);
      } else {
        setRefNames({});
      }
    })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCi(null);
        setHistory([]);
        setImpact([]);
        setClasses([]);
        setRelatedProblems([]);
        setRelatedIncidents([]);
        setRelatedChanges([]);
        setRefNames({});
        setPrevId(null);
        setNextId(null);
        setLoadError(err instanceof Error ? err.message : tCmdb('loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [id, listParams, tCmdb]);

  // Relationship management
  const [showRelForm, setShowRelForm] = useState(false);
  const [relSaving, setRelSaving] = useState(false);
  const [relError, setRelError] = useState('');
  const [relForm, setRelForm] = useState<RelForm>({ target: '', type: 'depends_on', notes: '', direction: 'outgoing' });
  const [ciSearch, setCiSearch] = useState('');
  const [ciSearchResults, setCiSearchResults] = useState<CI[]>([]);
  const [ciSearching, setCiSearching] = useState(false);
  const [selectedFlowEdgeId, setSelectedFlowEdgeId] = useState<string | null>(null);

  const isRelFormDirty = showRelForm && (
    !!relForm.target || !!relForm.notes.trim() || relForm.type !== 'depends_on' || relForm.direction !== 'outgoing'
  );

  const {
    dialogOpen: unsavedDialogOpen,
    guardNavigate,
    stayOnPage,
    leaveWithoutSaving,
  } = useUnsavedChangesGuard({
    isDirty: isRelFormDirty,
    enabled: canEdit,
  });

  const navigateTo = useCallback((ciId: string) => {
    guardNavigate(`/cmdb/${ciId}`, { state: { listParams }, replace: true });
  }, [guardNavigate, listParams]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft' && prevId) navigateTo(prevId);
      if (e.key === 'ArrowRight' && nextId) navigateTo(nextId);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [prevId, nextId, navigateTo]);

  const [prevCiSearch, setPrevCiSearch] = useState(ciSearch);
  if (ciSearch !== prevCiSearch) {
    setPrevCiSearch(ciSearch);
    if (ciSearch.length < 2) setCiSearchResults([]);
  }

  useEffect(() => {
    if (ciSearch.length < 2) return;
    const timer = setTimeout(() => {
      setCiSearching(true);
      cmdb.items({ search: ciSearch, context: 'picker' }, 1, 10).then((res) => {
        setCiSearchResults(res.items.filter((i) => i.id !== id));
        setCiSearching(false);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [ciSearch, id]);

  const handleAddRelationship = async () => {
    if (!relForm.target || !id) return;
    setRelSaving(true);
    setRelError('');
    try {
      const payload = relForm.direction === 'outgoing'
        ? { source_ci_id: id, target_ci_id: relForm.target, relationship_type: relForm.type, notes: relForm.notes || undefined }
        : { source_ci_id: relForm.target, target_ci_id: id, relationship_type: relForm.type, notes: relForm.notes || undefined };
      await cmdb.createRelationship(payload as Parameters<typeof cmdb.createRelationship>[0]);
      setShowRelForm(false);
      setRelForm({ target: '', type: 'depends_on', notes: '', direction: 'outgoing' });
      setCiSearch('');
      setCiSearchResults([]);
      loadCi(id);
    } catch (err: unknown) {
      setRelError(err instanceof Error ? err.message : tCmdb('createRelationshipFailed'));
    } finally {
      setRelSaving(false);
    }
  };

  const cancelRelForm = () => {
    setShowRelForm(false);
    setRelError('');
    setCiSearch('');
    setCiSearchResults([]);
    setRelForm({ target: '', type: 'depends_on', notes: '', direction: 'outgoing' });
  };

  const handleDeleteRelationship = async (relId: string) => {
    if (!confirm(tCmdb('confirmRemoveRelationship'))) return;
    try {
      await cmdb.deleteRelationship(relId);
      if (id) loadCi(id);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : tCmdb('deleteRelationshipFailed'));
    }
  };

  return {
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
  };
}
